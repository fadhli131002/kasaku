import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { config } from '../config.js';
import { AppError } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import { generateRemindersForUser, isWebPushReady } from '../lib/scheduler.js';
import { requireAuthCompleted } from '../plugins/auth.js';

const pushSubscribeSchema = z.object({
  endpoint: z.string().url(),
  keys: z.object({
    p256dh: z.string().min(1),
    auth: z.string().min(1),
  }),
});

export async function notificationRoutes(app: FastifyInstance) {
  app.get('/notifications', { preHandler: [requireAuthCompleted] }, async (request) => {
    const userId = request.user!.id;
    // Generate up-to-date reminders cleanly
    await generateRemindersForUser(userId);

    const [notifications, unreadCount, pushCount] = await Promise.all([
      prisma.notification.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 40,
      }),
      prisma.notification.count({
        where: { userId, readAt: null },
      }),
      prisma.pushSubscription.count({ where: { userId } }),
    ]);

    return {
      unreadCount,
      webPushSupported: isWebPushReady(),
      webPushSubscribed: pushCount > 0,
      notifications: notifications.map((n) => ({
        id: n.id,
        type: n.type,
        title: n.title,
        body: n.body,
        link: n.link,
        readAt: n.readAt ? n.readAt.toISOString() : null,
        createdAt: n.createdAt.toISOString(),
      })),
    };
  });

  app.post('/notifications/read-all', { preHandler: [requireAuthCompleted] }, async (request) => {
    await prisma.notification.updateMany({
      where: { userId: request.user!.id, readAt: null },
      data: { readAt: new Date() },
    });
    return { ok: true };
  });

  app.patch('/notifications/:id/read', { preHandler: [requireAuthCompleted] }, async (request) => {
    const { id } = z.object({ id: z.string().min(1) }).parse(request.params);
    const existing = await prisma.notification.findFirst({
      where: { id, userId: request.user!.id },
    });
    if (!existing) throw new AppError(404, 'NOT_FOUND', 'Notifikasi tidak ditemukan.');

    await prisma.notification.update({
      where: { id: existing.id },
      data: { readAt: new Date() },
    });
    return { ok: true };
  });

  app.get('/notifications/vapid-public-key', { preHandler: [requireAuthCompleted] }, async () => {
    return {
      publicKey: isWebPushReady() ? config.VAPID_PUBLIC_KEY : null,
    };
  });

  app.post(
    '/notifications/push-subscribe',
    { preHandler: [requireAuthCompleted] },
    async (request, reply) => {
      const body = pushSubscribeSchema.parse(request.body);
      const userId = request.user!.id;

      await prisma.pushSubscription.upsert({
        where: { endpoint: body.endpoint },
        update: {
          userId,
          p256dh: body.keys.p256dh,
          auth: body.keys.auth,
        },
        create: {
          userId,
          endpoint: body.endpoint,
          p256dh: body.keys.p256dh,
          auth: body.keys.auth,
        },
      });

      return reply.status(201).send({ ok: true });
    }
  );

  app.post(
    '/notifications/push-unsubscribe',
    { preHandler: [requireAuthCompleted] },
    async (request) => {
      const body = z.object({ endpoint: z.string().url() }).parse(request.body);
      await prisma.pushSubscription.deleteMany({
        where: { userId: request.user!.id, endpoint: body.endpoint },
      });
      return { ok: true };
    }
  );
}
