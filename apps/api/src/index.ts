import { buildApp } from './app.js';
import { config } from './config.js';
import { prisma } from './lib/prisma.js';
import { startBackgroundScheduler } from './lib/scheduler.js';

async function start() {
  const app = await buildApp();
  const stopScheduler = startBackgroundScheduler({
    info: (msg) => app.log.info(msg),
    error: (err) => app.log.error(err),
  });

  const shutdown = async () => {
    stopScheduler();
    await app.close();
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  try {
    await app.listen({ port: config.PORT, host: config.HOST });
    app.log.info(`API Keuangan Keluarga berjalan di http://${config.HOST}:${config.PORT}`);
  } catch (err) {
    stopScheduler();
    app.log.error(err);
    await prisma.$disconnect();
    process.exit(1);
  }
}

start();
