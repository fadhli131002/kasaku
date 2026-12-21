import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import { config } from './config.js';
import { globalErrorHandler } from './lib/errors.js';
import { adminRoutes } from './routes/admin.js';
import { authRoutes } from './routes/auth.js';
import { budgetRoutes } from './routes/budgets.js';
import { categoryRoutes } from './routes/categories.js';
import { dashboardRoutes } from './routes/dashboard.js';
import { debtRoutes } from './routes/debts.js';
import { exportRoutes } from './routes/exports.js';
import { familyRoutes } from './routes/family.js';
import { goalRoutes } from './routes/goals.js';
import { healthRoutes } from './routes/health.js';
import { notificationRoutes } from './routes/notifications.js';
import { receiptRoutes } from './routes/receipts.js';
import { recurringRoutes } from './routes/recurring.js';
import { reportRoutes } from './routes/reports.js';
import { templateRoutes } from './routes/templates.js';
import { transactionRoutes } from './routes/transactions.js';
import { walletRoutes } from './routes/wallets.js';

export async function buildApp(options: { logger?: boolean } = {}) {
  const app = Fastify({
    logger: options.logger ?? config.NODE_ENV === 'development',
    trustProxy: true,
  });

  app.decorateRequest('user', null);
  app.decorateRequest('sessionId', null);

  // Prevent browser, proxy, or Service Worker caching of private financial API responses
  app.addHook('onSend', async (request, reply, payload) => {
    if (request.url.startsWith('/api/')) {
      reply.header('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      reply.header('Pragma', 'no-cache');
      reply.header('Vary', 'Cookie');
    }
    return payload;
  });

  await app.register(helmet, {
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: 'same-site' },
  });

  await app.register(cors, {
    origin: config.APP_ORIGIN,
    credentials: true,
  });

  await app.register(cookie, {
    secret: config.SESSION_SECRET,
  });

  await app.register(multipart, {
    limits: {
      files: 1,
      fileSize: 8 * 1024 * 1024,
    },
  });

  await app.register(rateLimit, {
    max: 300,
    timeWindow: '1 minute',
  });

  app.setErrorHandler(globalErrorHandler);

  app.get('/api/v1/health', async () => ({ status: 'ok', time: new Date().toISOString() }));

  await app.register(
    async (api) => {
      await api.register(authRoutes);
      await api.register(adminRoutes);
      await api.register(walletRoutes);
      await api.register(categoryRoutes);
      await api.register(transactionRoutes);
      await api.register(templateRoutes);
      await api.register(budgetRoutes);
      await api.register(goalRoutes);
      await api.register(debtRoutes);
      await api.register(recurringRoutes);
      await api.register(notificationRoutes);
      await api.register(reportRoutes);
      await api.register(healthRoutes);
      await api.register(exportRoutes);
      await api.register(familyRoutes);
      await api.register(receiptRoutes);
      await api.register(dashboardRoutes);
    },
    { prefix: '/api/v1' }
  );

  return app;
}
