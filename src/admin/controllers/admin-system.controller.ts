import {
  Controller,
  Get,
  Post,
  Delete,
  Patch,
  Body,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { AdminSystemService } from '../services/admin-system.service';

@ApiTags('Admin - System')
@ApiBearerAuth('JWT-auth')
@Controller('admin/system')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'SUPER_ADMIN')
export class AdminSystemController {
  constructor(private readonly adminSystemService: AdminSystemService) {}

  // ==================== Existing Endpoints ====================

  @Get('health')
  @ApiOperation({ summary: 'Get system health status' })
  async getSystemHealth() {
    return this.adminSystemService.getSystemHealth();
  }

  @Get('logs')
  @ApiOperation({ summary: 'Get system logs' })
  async getSystemLogs() {
    return this.adminSystemService.getSystemLogs();
  }

  @Get('audit-logs')
  @ApiOperation({ summary: 'Get audit logs' })
  async getAuditLogs() {
    return this.adminSystemService.getAuditLogs();
  }

  @Post('cache/clear')
  @ApiOperation({ summary: 'Clear system cache' })
  async clearCache() {
    return this.adminSystemService.clearCache();
  }

  @Get('database/stats')
  @ApiOperation({ summary: 'Get database statistics' })
  async getDatabaseStats() {
    return this.adminSystemService.getDatabaseStats();
  }

  // ==================== Queue Management ====================

  @Get('jobs/queues')
  @ApiOperation({ summary: 'Get all queue health stats' })
  getQueues() {
    return this.adminSystemService.getQueues();
  }

  @Get('jobs/queues/:name/jobs')
  @ApiOperation({ summary: 'Get paginated jobs for a queue' })
  getQueueJobs(
    @Param('name') name: string,
    @Query('status') status = 'failed',
    @Query('page') page = 1,
  ) {
    return this.adminSystemService.getQueueJobs(name, status, Number(page));
  }

  @Post('jobs/queues/:name/jobs/:jobId/retry')
  @ApiOperation({ summary: 'Retry a failed job' })
  retryJob(@Param('name') name: string, @Param('jobId') jobId: string) {
    return this.adminSystemService.retryJob(name, jobId);
  }

  @Post('jobs/queues/:name/jobs/:jobId/remove')
  @ApiOperation({ summary: 'Remove a job' })
  removeJob(@Param('name') name: string, @Param('jobId') jobId: string) {
    return this.adminSystemService.removeJob(name, jobId);
  }

  @Post('jobs/queues/:name/clean')
  @ApiOperation({ summary: 'Clean old jobs from a queue' })
  cleanQueue(
    @Param('name') name: string,
    @Body() body: { status?: string; olderThanMs?: number },
  ) {
    return this.adminSystemService.cleanQueue(name, body.status, body.olderThanMs);
  }

  // ==================== Feature Flags ====================

  @Get('feature-flags')
  @ApiOperation({ summary: 'Get all feature flags' })
  getFeatureFlags() {
    return this.adminSystemService.getFeatureFlags();
  }

  @Post('feature-flags')
  @ApiOperation({ summary: 'Create a feature flag' })
  createFeatureFlag(
    @Body() body: { key: string; description?: string; isEnabled?: boolean; rollout?: number; audience?: object; createdBy?: string },
  ) {
    return this.adminSystemService.createFeatureFlag(body);
  }

  @Patch('feature-flags/:key')
  @ApiOperation({ summary: 'Update a feature flag' })
  updateFeatureFlag(
    @Param('key') key: string,
    @Body() body: { description?: string; isEnabled?: boolean; rollout?: number; audience?: object; updatedBy?: string },
  ) {
    return this.adminSystemService.updateFeatureFlag(key, body);
  }

  @Delete('feature-flags/:key')
  @ApiOperation({ summary: 'Delete a feature flag' })
  deleteFeatureFlag(@Param('key') key: string) {
    return this.adminSystemService.deleteFeatureFlag(key);
  }

  // ==================== Maintenance Mode ====================

  @Get('maintenance')
  @ApiOperation({ summary: 'Get maintenance mode status' })
  getMaintenance() {
    return this.adminSystemService.getMaintenance();
  }

  @Post('maintenance')
  @ApiOperation({ summary: 'Set maintenance mode' })
  setMaintenance(
    @Body() body: { enabled: boolean; message?: string; allowedRoles?: string[] },
  ) {
    return this.adminSystemService.setMaintenance(body.enabled, body.message, body.allowedRoles);
  }

  // ==================== Cache Flush ====================

  @Post('cache/flush')
  @ApiOperation({ summary: 'Flush cache (all or by key)' })
  flushCache(@Body() body: { key?: string }) {
    return this.adminSystemService.flushCache(body.key);
  }
}
