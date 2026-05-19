import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { AdminAnalyticsService } from '../services/admin-analytics.service';

@ApiTags('Admin - Analytics')
@ApiBearerAuth('JWT-auth')
@Controller('admin/analytics')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Roles('SUPER_ADMIN', 'ADMIN', 'MODERATOR', 'SUPPORT', 'EDITOR')
@Permissions('analytics.read')
export class AdminAnalyticsController {
  constructor(private readonly svc: AdminAnalyticsService) {}

  @Get('traffic')
  @ApiQuery({ name: 'range', required: false, enum: ['7d','30d','90d','12m'] })
  getTraffic(@Query('range') range = '30d') { return this.svc.getTraffic(range); }

  @Get('content')
  getContent(@Query('range') range = '30d') { return this.svc.getContent(range); }

  @Get('users')
  getUsers(@Query('range') range = '30d') { return this.svc.getUsers(range); }

  @Get('revenue')
  getRevenue(@Query('range') range = '30d') { return this.svc.getRevenue(range); }
}
