import { FastifyInstance } from 'fastify';
import { UserRole } from '@prisma/client';
import { z } from 'zod';
import { LOGIN_LOCKOUT_MINUTES, LOGIN_MAX_ATTEMPTS } from '../config.js';
import { AppError } from '../lib/errors.js';
import { hashPassword, verifyPassword } from '../lib/password.js';
import { prisma } from '../lib/prisma.js';
import {
  clearSessionCookie,
  createSession,
  revokeSession,
  setSessionCookie,
} from '../lib/session.js';
import { requireAuth, requireAuthCompleted } from '../plugins/auth.js';

const loginSchema = z.object({
  username: z.string().trim().min(1, 'Nama pengguna wajib diisi.'),
  password: z.string().min(1, 'Kata sandi wajib diisi.'),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Kata sandi saat ini wajib diisi.'),
  newPassword: z
    .string()
    .min(8, 'Kata sandi baru minimal 8 karakter.')
    .max(128, 'Kata sandi baru maksimal 128 karakter.'),
});

const updateProfileSchema = z.object({
  displayName: z.string().trim().min(1, 'Nama tampilan wajib diisi.').max(80).optional(),
  periodStartDay: z.number().int().min(1).max(28).optional(),
  budgetWarningThreshold: z.number().int().min(50).max(99).optional(),
  shareOverviewWithMembers: z.boolean().optional(),
});

export async function authRoutes(app: FastifyInstance) {
  app.post(
    '/auth/login',
    {
      config: {
        rateLimit: {
          max: 15,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const body = loginSchema.parse(request.body);
      const username = body.username.toLowerCase();

      const user = await prisma.user.findUnique({ where: { username } });
      if (!user) {
        throw new AppError(401, 'INVALID_CREDENTIALS', 'Nama pengguna atau kata sandi salah.');
      }

      if (!user.isActive) {
        throw new AppError(
          403,
          'ACCOUNT_DISABLED',
          'Akun ini dinonaktifkan. Hubungi Admin Keluarga untuk mengaktifkannya kembali.'
        );
      }

      if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
        const remainingMinutes = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60000);
        throw new AppError(
          423,
          'ACCOUNT_LOCKED',
          `Terlalu banyak percobaan gagal. Coba lagi dalam ${remainingMinutes} menit.`
        );
      }

      const valid = await verifyPassword(user.passwordHash, body.password);
      if (!valid) {
        const nextAttempts = user.failedLoginAttempts + 1;
        const shouldLock = nextAttempts >= LOGIN_MAX_ATTEMPTS;
        await prisma.user.update({
          where: { id: user.id },
          data: {
            failedLoginAttempts: shouldLock ? 0 : nextAttempts,
            lockedUntil: shouldLock
              ? new Date(Date.now() + LOGIN_LOCKOUT_MINUTES * 60 * 1000)
              : null,
          },
        });

        if (shouldLock) {
          throw new AppError(
            423,
            'ACCOUNT_LOCKED',
            `Akun dikunci sementara selama ${LOGIN_LOCKOUT_MINUTES} menit karena 5 kali gagal masuk.`
          );
        }

        throw new AppError(401, 'INVALID_CREDENTIALS', 'Nama pengguna atau kata sandi salah.');
      }

      if (user.failedLoginAttempts > 0 || user.lockedUntil) {
        await prisma.user.update({
          where: { id: user.id },
          data: { failedLoginAttempts: 0, lockedUntil: null },
        });
      }

      const { rawToken, session } = await createSession({
        userId: user.id,
        userAgent: request.headers['user-agent'],
        ipAddress: request.ip,
      });

      setSessionCookie(reply, rawToken, session.expiresAt);

      return {
        user: {
          id: user.id,
          username: user.username,
          displayName: user.displayName,
          role: user.role,
          mustChangePassword: user.mustChangePassword,
          periodStartDay: user.periodStartDay,
          budgetWarningThreshold: user.budgetWarningThreshold,
          shareOverviewWithMembers: user.shareOverviewWithMembers,
        },
      };
    }
  );

  app.post('/auth/logout', { preHandler: [requireAuth] }, async (request, reply) => {
    if (request.sessionId) {
      await revokeSession(request.sessionId);
    }
    clearSessionCookie(reply);
    return { ok: true };
  });

  app.get('/auth/me', { preHandler: [requireAuth] }, async (request) => {
    const user = request.user!;
    return {
      user: {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        role: user.role,
        mustChangePassword: user.mustChangePassword,
        periodStartDay: user.periodStartDay,
        budgetWarningThreshold: user.budgetWarningThreshold,
        shareOverviewWithMembers: user.shareOverviewWithMembers,
      },
    };
  });

  app.post('/auth/change-password', { preHandler: [requireAuth] }, async (request) => {
    const body = changePasswordSchema.parse(request.body);
    const currentUser = await prisma.user.findUnique({ where: { id: request.user!.id } });
    if (!currentUser) {
      throw new AppError(404, 'NOT_FOUND', 'Akun tidak ditemukan.');
    }

    const valid = await verifyPassword(currentUser.passwordHash, body.currentPassword);
    if (!valid) {
      throw new AppError(400, 'INVALID_PASSWORD', 'Kata sandi saat ini tidak sesuai.');
    }

    if (body.currentPassword === body.newPassword) {
      throw new AppError(
        400,
        'SAME_PASSWORD',
        'Kata sandi baru harus berbeda dari kata sandi sebelumnya.'
      );
    }

    const newHash = await hashPassword(body.newPassword);
    await prisma.$transaction([
      prisma.user.update({
        where: { id: currentUser.id },
        data: { passwordHash: newHash, mustChangePassword: false },
      }),
      prisma.auditLog.create({
        data: {
          userId: currentUser.id,
          action: 'CHANGE_PASSWORD',
          entity: 'user',
          entityId: currentUser.id,
        },
      }),
    ]);

    return { ok: true };
  });

  app.patch('/auth/profile', { preHandler: [requireAuthCompleted] }, async (request) => {
    const body = updateProfileSchema.parse(request.body);
    const isAdmin = request.user!.role === UserRole.admin;
    const updated = await prisma.user.update({
      where: { id: request.user!.id },
      data: {
        ...(body.displayName !== undefined ? { displayName: body.displayName } : {}),
        ...(body.periodStartDay !== undefined ? { periodStartDay: body.periodStartDay } : {}),
        ...(body.budgetWarningThreshold !== undefined
          ? { budgetWarningThreshold: body.budgetWarningThreshold }
          : {}),
        ...(isAdmin && body.shareOverviewWithMembers !== undefined
          ? { shareOverviewWithMembers: body.shareOverviewWithMembers }
          : {}),
      },
      select: {
        id: true,
        username: true,
        displayName: true,
        role: true,
        mustChangePassword: true,
        periodStartDay: true,
        budgetWarningThreshold: true,
        shareOverviewWithMembers: true,
      },
    });

    return { user: updated };
  });
}
