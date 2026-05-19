import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { APP_GUARD, APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { RouterModule } from '@nestjs/core';
import { LoggerModule } from 'nestjs-pino';
import { BullModule } from '@nestjs/bullmq';

import { SecurityMiddleware } from './common/middleware/security.middleware';
import { AuthModule } from './auth/auth.module';
import { PrismaModule } from './prisma/prisma.module';
import { CommonModule } from './common/common.module';
import { validateEnv } from './config/env.config';
import { HealthModule } from './health/health.module';
import { AllExceptionsFilter } from './common/exceptions/http-exception.filter';
import { ResponseTransformInterceptor } from './common/interceptors/response-transform.interceptor';
import { CorrelationIdInterceptor } from './common/interceptors/correlation-id.interceptor';
import { BlogModule } from './blog/blog.module';
import { AdminModule } from './admin/admin.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { CmsModule } from './cms/cms.module';
import { NotificationModule } from './notification/notification.module';
import { CategoryModule } from './category/category.module';
import { redisConfig } from './config/redis.config';
import { QUEUES } from './queues/queue.constants';
import { AdminApiModule } from './api/admin/admin-api.module';
import { WebApiModule } from './api/web/web-api.module';
import { MobileApiModule } from './api/mobile/mobile-api.module';
import { PublicApiModule } from './api/public/public-api.module';
import { InternalApiModule } from './api/internal/internal-api.module';
import { PaymentsModule } from './payments/payments.module';
import { ScheduleModule } from '@nestjs/schedule';
import { RedisModule } from './common/redis/redis.module';
import { QuizModule } from './quiz/quiz.module';
import { RewardsModule } from './rewards/rewards.module';
import { LeaderboardModule } from './leaderboard/leaderboard.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateEnv,
      envFilePath: ['.env.local', '.env'],
    }),

    BullModule.forRoot({ connection: redisConfig }),
    BullModule.registerQueue(
      { name: QUEUES.NOTIFICATION },
      { name: QUEUES.EMAIL },
      { name: QUEUES.ANALYTICS },
      { name: QUEUES.BILLING },
      { name: QUEUES.WEBHOOK },
    ),

    LoggerModule.forRoot({
      pinoHttp: {
        transport:
          process.env.NODE_ENV !== 'production'
            ? { target: 'pino-pretty', options: { singleLine: true, colorize: true, translateTime: 'SYS:standard', ignore: 'pid,hostname' } }
            : undefined,
        level: process.env.LOG_LEVEL || 'info',
        serializers: {
          req(req: { id: string; method: string; url: string; headers: Record<string, string | undefined> }) {
            return {
              id: req.id,
              method: req.method,
              url: req.url,
              headers: {
                ...req.headers,
                authorization: req.headers.authorization ? '[REDACTED]' : undefined,
                cookie: req.headers.cookie ? '[REDACTED]' : undefined,
              },
            };
          },
          res(res: { statusCode: number }) {
            return { statusCode: res.statusCode };
          },
        },
      },
    }),

    // Per-surface throttler — named limiters
    ThrottlerModule.forRoot([
      { name: 'auth',   ttl: 15 * 60 * 1000, limit: process.env.NODE_ENV === 'production' ? 5 : 1000 },
      { name: 'mobile', ttl: 60 * 1000,       limit: 120 },
      { name: 'web',    ttl: 60 * 1000,       limit: 60  },
      { name: 'admin',  ttl: 60 * 1000,       limit: 200 },
      { name: 'public', ttl: 60 * 1000,       limit: 30  },
      { name: 'global', ttl: 60 * 1000,       limit: 100 },
    ]),

    ScheduleModule.forRoot(),

    // Core modules
    PrismaModule,
    CommonModule,
    HealthModule,
    RedisModule,
    AuthModule,
    BlogModule,
    AdminModule,
    PaymentsModule,
    AnalyticsModule,
    CmsModule,
    NotificationModule,
    CategoryModule,

    // MedhaRank quiz modules
    QuizModule,
    RewardsModule,
    LeaderboardModule,

    // Surface modules
    AdminApiModule,
    WebApiModule,
    MobileApiModule,
    PublicApiModule,
    InternalApiModule,

    // Route tree
    RouterModule.register([
      { path: 'v1/admin',    module: AdminApiModule    },
      { path: 'v1/web',      module: WebApiModule      },
      { path: 'v1/mobile',   module: MobileApiModule   },
      { path: 'v1/public',   module: PublicApiModule   },
      { path: 'v1/internal', module: InternalApiModule },
    ]),
  ],
  providers: [
    { provide: APP_FILTER,       useClass: AllExceptionsFilter          },
    { provide: APP_INTERCEPTOR,  useClass: CorrelationIdInterceptor     },
    { provide: APP_INTERCEPTOR,  useClass: ResponseTransformInterceptor },
    { provide: APP_GUARD,        useClass: ThrottlerGuard               },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(SecurityMiddleware).forRoutes('*');
  }
}
