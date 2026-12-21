import { FastifyInstance } from 'fastify';
import { UserRole } from '@prisma/client';
import { z } from 'zod';
import { provisionUserDefaults } from '../lib/defaults.js';
import { AppError } from '../lib/errors.js';
import { hashPassword } from '../lib/password.js';
import { prisma } from '../lib/prisma.js';
import { revokeAllUserSessions } from '../lib/session.js';
import { requireAdmin } from '../plugins/auth.js';

const createUserSchema = z.object({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .min(3, 'Nama pengguna minimal 3 karakter.')
    .max(32, 'Nama pengguna maksimal 32 karakter.')
    .regex(/^[a-z0-9._-]+$/, 'Nama pengguna hanya boleh huruf kecil, angka, titik, garis bawah, atau tanda hubung.'),
  displayName: z.string().trim().min(1, 'Nama tampilan wajib diisi.').max(80),
  temporaryPassword: z.string().min(8, 'Kata sandi sementara minimal 8 karakter.').max(128),
  role: z.enum(['admin', 'member']).default('member'),
});

const toggleStatusSchema = z.object({
  isActive: z.boolean(),
});

const resetPasswordSchema = z.object({
  temporaryPassword: z.string().min(8, 'Kata sandi sementara minimal 8 karakter.').max(128),
});

export async function adminRoutes(app: FastifyInstance) {
  app.get('/admin/users', { preHandler: [requireAdmin] }, async (request) => {
    // Strictly returns account metadata only; never any financial data.
    const users = await prisma.user.findMany({
      where: { householdId: request.user!.householdId },
      orderBy: [{ role: 'asc' }, { createdAt: 'asc' }],
      select: {
        id: true,
        username: true,
        displayName: true,
        role: true,
        isActive: true,
        mustChangePassword: true,
        createdAt: true,
      },
    });

    return { users };
  });

  app.post('/admin/users', { preHandler: [requireAdmin] }, async (request, reply) => {
    const body = createUserSchema.parse(request.body);
    const existing = await prisma.user.findUnique({ where: { username: body.username } });
    if (existing) {
      throw new AppError(409, 'USERNAME_TAKEN', 'Nama pengguna sudah digunakan anggota lain.');
    }

    const passwordHash = await hashPassword(body.temporaryPassword);

    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          householdId: request.user!.householdId,
          username: body.username,
          displayName: body.displayName,
          passwordHash,
          role: body.role === 'admin' ? UserRole.admin : UserRole.member,
          isActive: true,
          mustChangePassword: true,
          periodStartDay: 1,
        },
        select: {
          id: true,
          username: true,
          displayName: true,
          role: true,
          isActive: true,
          mustChangePassword: true,
          createdAt: true,
        },
      });

      await provisionUserDefaults(tx, user.id);

      await tx.auditLog.create({
        data: {
          userId: request.user!.id,
          action: 'ADMIN_CREATE_USER',
          entity: 'user',
          entityId: user.id,
          metadata: { username: user.username, role: user.role },
        },
      });

      return user;
    });

    return reply.status(201).send({ user: created });
  });

  app.patch('/admin/users/:id/status', { preHandler: [requireAdmin] }, async (request) => {
    const { id } = z.object({ id: z.string().min(1) }).parse(request.params);
    const body = toggleStatusSchema.parse(request.body);

    if (id === request.user!.id && !body.isActive) {
      throw new AppError(400, 'CANNOT_DISABLE_SELF', 'Anda tidak dapat menonaktifkan akun sendiri.');
    }

    const target = await prisma.user.findFirst({
      where: { id, householdId: request.user!.householdId },
    });
    if (!target) {
      throw new AppError(404, 'NOT_FOUND', 'Anggota tidak ditemukan.');
    }

    const updated = await prisma.user.update({
      where: { id: target.id },
      data: { isActive: body.isActive },
      select: {
        id: true,
        username: true,
        displayName: true,
        role: true,
        isActive: true,
        mustChangePassword: true,
        createdAt: true,
      },
    });

    if (!body.isActive) {
      await revokeAllUserSessions(target.id);
    }

    await prisma.auditLog.create({
      data: {
        userId: request.user!.id,
        action: body.isActive ? 'ADMIN_ENABLE_USER' : 'ADMIN_DISABLE_USER',
        entity: 'user',
        entityId: target.id,
      },
    });

    return { user: updated };
  });

  app.post('/admin/users/:id/reset-password', { preHandler: [requireAdmin] }, async (request) => {
    const { id } = z.object({ id: z.string().min(1) }).parse(request.params);
    const body = resetPasswordSchema.parse(request.body);

    const target = await prisma.user.findFirst({
      where: { id, householdId: request.user!.householdId },
    });
    if (!target) {
      throw new AppError(404, 'NOT_FOUND', 'Anggota tidak ditemukan.');
    }

    const passwordHash = await hashPassword(body.temporaryPassword);
    await prisma.user.update({
      where: { id: target.id },
      data: {
        passwordHash,
        mustChangePassword: true,
        failedLoginAttempts: 0,
        lockedUntil: null,
      },
    });

    await revokeAllUserSessions(target.id);

    await prisma.auditLog.create({
      data: {
        userId: request.user!.id,
        action: 'ADMIN_RESET_PASSWORD',
        entity: 'user',
        entityId: target.id,
      },
    });

    return { ok: true };
  });
}
