import { INestApplication, Logger } from '@nestjs/common';

const logger = new Logger('Bootstrap');

export function setupShutdown(app: INestApplication): void {
  app.enableShutdownHooks();

  const signals: NodeJS.Signals[] = ['SIGTERM', 'SIGINT'];
  for (const signal of signals) {
    process.on(signal, async () => {
      logger.log(`Received ${signal}, shutting down gracefully...`);
      await app.close();
      process.exit(0);
    });
  }
}
