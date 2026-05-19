import { NestFactory } from '@nestjs/core';
import { ValidationPipe, VersioningType } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Logger } from 'nestjs-pino';
import * as Sentry from '@sentry/node';
import { AppModule } from './app.module';
import { applySecurity } from './bootstrap/security';
import { setupSwagger } from './bootstrap/swagger';
import { setupShutdown } from './bootstrap/shutdown';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });

  const configService = app.get(ConfigService);
  const port = configService.get<number>('PORT', 8000);
  const nodeEnv = configService.get<string>('NODE_ENV', 'development');
  const corsOrigin = configService.get<string>('CORS_ORIGIN', 'http://localhost:3000');

  app.useLogger(app.get(Logger));

  const sentryDsn = configService.get<string>('SENTRY_DSN');
  if (sentryDsn && nodeEnv === 'production') {
    Sentry.init({ dsn: sentryDsn, environment: nodeEnv, tracesSampleRate: 0.2 });
  }

  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });

  applySecurity(app, nodeEnv, corsOrigin);

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
      stopAtFirstError: true,
      disableErrorMessages: nodeEnv === 'production',
    }),
  );

  if (nodeEnv !== 'production') {
    setupSwagger(app);
  }

  setupShutdown(app);

  await app.listen(port, '0.0.0.0');

  const logger = app.get(Logger);
  logger.log(`Application running on port ${port} [${nodeEnv}]`);
}

bootstrap().catch((err) => {
  console.error('Application failed to start:', err);
  process.exit(1);
});
