import { AdminCmsSettingsController } from './controllers/admin-cms-settings.controller';
import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule, ConfigService } from '@nestjs/config';

import { PrismaModule } from '../prisma/prisma.module';
import { CommonModule } from '../common/common.module';
import { CmsModule } from 'src/cms/cms.module';
import { UploadModule } from 'src/upload/upload.module';
import { PaymentsModule } from '../payments/payments.module';
import { QUEUES } from '../queues/queue.constants';

import { AdminController } from './admin.controller';
import { AdminUsersController } from './controllers/admin-users.controller';
import { AdminBlogsController } from './controllers/admin-blogs.controller';
import { AdminRolesController } from './controllers/admin-roles.controller';
import { AdminDashboardController } from './controllers/admin-dashboard.controller';
import { AdminSystemController } from './controllers/admin-system.controller';
import { AdminMediaController } from './controllers/admin-media.controller';
import { AdminMeController } from './controllers/admin-me.controller';
import { AdminAnalyticsController } from './controllers/admin-analytics.controller';
import { AdminNotificationsController } from './controllers/admin-notifications.controller';
import { AdminReportsController } from './controllers/admin-reports.controller';
import { AdminAuditLogsController } from './controllers/admin-audit-logs.controller';
import { AdminSearchController } from './controllers/admin-search.controller';

import { AdminService } from './admin.service';
import { AdminUsersService } from './services/admin-users.service';
import { AdminBlogsService } from './services/admin-blogs.service';
import { AdminRolesService } from './services/admin-roles.service';
import { AdminDashboardService } from './services/admin-dashboard.service';
import { AdminSystemService } from './services/admin-system.service';
import { AdminMediaService } from './services/admin-media.service';
import { AdminMeService } from './services/admin-me.service';
import { AdminAnalyticsService } from './services/admin-analytics.service';
import { AdminNotificationsService } from './services/admin-notifications.service';
import { AdminReportsService } from './services/admin-reports.service';
import { AdminSearchService } from './services/admin-search.service';
import { AdminBillingService } from './services/admin-billing.service';
import { AdminBillingController } from './controllers/admin-billing.controller';

@Module({
  imports: [
    PrismaModule,
    CommonModule,
    CmsModule,
    UploadModule,
    PaymentsModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (cs: ConfigService) => ({
        secret: cs.get<string>('JWT_SECRET'),
        signOptions: { expiresIn: cs.get('JWT_EXPIRES_IN', '15m') as any },
      }),
    }),
    BullModule.registerQueue(
      { name: QUEUES.EMAIL },
      { name: QUEUES.NOTIFICATION },
      { name: QUEUES.ANALYTICS },
    ),
  ],
  controllers: [
    AdminController,
    AdminUsersController,
    AdminBlogsController,
    AdminRolesController,
    AdminDashboardController,
    AdminSystemController,
    AdminCmsSettingsController,
    AdminMediaController,
    AdminMeController,
    AdminAnalyticsController,
    AdminNotificationsController,
    AdminReportsController,
    AdminAuditLogsController,
    AdminSearchController,
    AdminBillingController,
  ],
  providers: [
    AdminService,
    AdminUsersService,
    AdminBlogsService,
    AdminRolesService,
    AdminDashboardService,
    AdminSystemService,
    AdminMediaService,
    AdminMeService,
    AdminAnalyticsService,
    AdminNotificationsService,
    AdminReportsService,
    AdminSearchService,
    AdminBillingService,
  ],
  exports: [
    AdminService,
    AdminUsersService,
    AdminBlogsService,
    AdminRolesService,
    AdminDashboardService,
    AdminSystemService,
    AdminMediaService,
    AdminMeService,
    AdminAnalyticsService,
    AdminNotificationsService,
    AdminReportsService,
    AdminSearchService,
    AdminBillingService,
  ],
})
export class AdminModule {}
