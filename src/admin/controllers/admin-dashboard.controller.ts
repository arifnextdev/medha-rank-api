import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { AdminDashboardService } from '../services/admin-dashboard.service';

@ApiTags('Admin - Dashboard')
@ApiBearerAuth('JWT-auth')
@Controller('admin/dashboard')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'SUPER_ADMIN', 'MODERATOR', 'SUPPORT', 'EDITOR')
export class AdminDashboardController {
  constructor(private readonly svc: AdminDashboardService) {}

  @Get()
  @ApiQuery({ name: 'range', required: false, enum: ['7d','30d','90d','12m'] })
  getDashboard(@Query('range') range = '30d') {
    return this.svc.getDashboard(range);
  }

  @Get('stats')
  getStats() { return this.svc.getDashboardStats(); }

  @Get('recent-activities')
  getRecentActivities() { return this.svc.getRecentActivities(); }

  @Get('analytics')
  getAnalytics() { return this.svc.getAnalytics(); }
}
