import { Module } from '@nestjs/common';
import { BlogModule } from '../../blog/blog.module';
import { CmsModule } from '../../cms/cms.module';
import { CategoryModule } from '../../category/category.module';
import { HealthModule } from '../../health/health.module';

@Module({
  imports: [BlogModule, CmsModule, CategoryModule, HealthModule],
})
export class PublicApiModule {}
