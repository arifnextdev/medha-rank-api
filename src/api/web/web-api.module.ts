import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { BlogModule } from '../../blog/blog.module';
import { CmsModule } from '../../cms/cms.module';
import { NotificationModule } from '../../notification/notification.module';

@Module({
  imports: [AuthModule, BlogModule, CmsModule, NotificationModule],
})
export class WebApiModule {}
