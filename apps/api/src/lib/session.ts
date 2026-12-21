import crypto from 'node:crypto';
import { FastifyReply } from 'fastify';
import { prisma } from './prisma.js';
import {
  config,
  SESSION_COOKIE_NAME,
  SESSION_SLIDING_REFRESH_MS,
  SESSION_TTL_MS,
} from '../config.js';

export function hashSessionToken(rawToken: string): string {
  return crypto.createHmac('sha256', config.SESSION_SECRET).update(rawToken).digest('hex');
}

export async function createSession(params: {
  userId: string;
  userAgent?: string;
  ipAddress?: string;
}) {
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  const session = await prisma.session.create({
    data: {
      userId: params.userId,
      tokenHash,
      expiresAt,
      userAgent: params.userAgent?.slice(0, 255),
      ipAddress: params.ipAddress?.slice(0, 64),
    },
  });

  return { rawToken, session };
}

export function setSessionCookie(reply: FastifyReply, rawToken: string, expiresAt: Date) {
  reply.setCookie(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    secure: config.COOKIE_SECURE,
    sameSite: 'lax',
    path: '/',
    expires: expiresAt,
  });
}

export function clearSessionCookie(reply: FastifyReply) {
  reply.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: config.COOKIE_SECURE,
    sameSite: 'lax',
    path: '/',
  });
}

export async function lookupAndRefreshSession(rawToken: string, reply: FastifyReply) {
  const tokenHash = hashSessionToken(rawToken);
  const session = await prisma.session.findUnique({
    where: { tokenHash },
    include: {
      user: {
        select: {
          id: true,
          householdId: true,
          username: true,
          displayName: true,
          role: true,
          isActive: true,
          mustChangePassword: true,
          periodStartDay: true,
          budgetWarningThreshold: true,
          shareOverviewWithMembers: true,
          createdAt: true,
        },
      },
    },
  });

  if (!session) return null;

  const now = Date.now();
  if (session.expiresAt.getTime() <= now || !session.user.isActive) {
    await prisma.session.delete({ where: { id: session.id } }).catch(() => {});
    clearSessionCookie(reply);
    return null;
  }

  // Sliding 30-day renewal when active
  if (now - session.lastActiveAt.getTime() >= SESSION_SLIDING_REFRESH_MS) {
    const newExpiresAt = new Date(now + SESSION_TTL_MS);
    await prisma.session
      .update({
        where: { id: session.id },
        data: { lastActiveAt: new Date(now), expiresAt: newExpiresAt },
      })
      .catch(() => {});
    setSessionCookie(reply, rawToken, newExpiresAt);
  }

  return session;
}

export async function revokeSession(sessionId: string) {
  await prisma.session.delete({ where: { id: sessionId } }).catch(() => {});
}

export async function revokeAllUserSessions(userId: string) {
  await prisma.session.deleteMany({ where: { userId } });
}
