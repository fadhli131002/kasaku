import { FastifyReply, FastifyRequest } from 'fastify';
import { UserRole } from '@prisma/client';
import { SESSION_COOKIE_NAME } from '../config.js';
import { AppError } from '../lib/errors.js';
import { lookupAndRefreshSession } from '../lib/session.js';

export interface AuthUser {
  id: string;
  householdId: string;
  username: string;
  displayName: string;
  role: UserRole;
  isActive: boolean;
  mustChangePassword: boolean;
  periodStartDay: number;
  budgetWarningThreshold: number;
  shareOverviewWithMembers: boolean;
  createdAt: Date;
}

declare module 'fastify' {
  interface FastifyRequest {
    user: AuthUser | null;
    sessionId: string | null;
  }
}

export async function requireAuth(request: FastifyRequest, reply: FastifyReply) {
  const rawToken = request.cookies[SESSION_COOKIE_NAME];
  if (!rawToken) {
    throw new AppError(401, 'UNAUTHORIZED', 'Sesi tidak ditemukan. Silakan masuk kembali.');
  }

  const session = await lookupAndRefreshSession(rawToken, reply);
  if (!session) {
    throw new AppError(401, 'UNAUTHORIZED', 'Sesi telah berakhir. Silakan masuk kembali.');
  }

  request.user = session.user;
  request.sessionId = session.id;
}

export async function requireAuthCompleted(request: FastifyRequest, reply: FastifyReply) {
  await requireAuth(request, reply);
  if (request.user?.mustChangePassword) {
    throw new AppError(
      403,
      'PASSWORD_CHANGE_REQUIRED',
      'Anda wajib mengganti kata sandi sementara terlebih dahulu.'
    );
  }
}

export async function requireAdmin(request: FastifyRequest, reply: FastifyReply) {
  await requireAuthCompleted(request, reply);
  if (request.user?.role !== UserRole.admin) {
    throw new AppError(403, 'FORBIDDEN', 'Akses hanya tersedia untuk Admin Keluarga.');
  }
}
