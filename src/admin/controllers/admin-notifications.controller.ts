import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser, CurrentUserPayload } from '../../common/decorators/current-user.decorator';
import { AdminNotificationsService } from '../services/admin-notifications.service';
import { CreateNotificationTemplateDto, UpdateNotificationTemplateDto, CreateBroadcastDto, EstimateAudienceDto } from '../dto/admin-notification.dto';

@ApiTags('Admin - Notifications')
@ApiBearerAuth('JWT-auth')
@Controller('admin/notifications')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('SUPER_ADMIN', 'ADMIN')
export class AdminNotificationsController {
  constructor(private readonly svc: AdminNotificationsService) {}

  @Get('templates')
  getTemplates(@Query('channel') channel?: string) { return this.svc.findTemplates(channel); }

  @Get('templates/:id')
  getTemplate(@Param('id') id: string) { return this.svc.findTemplate(id); }

  @Post('templates')
  createTemplate(@Body() dto: CreateNotificationTemplateDto) {
    return this.svc.createTemplate(dto);
  }

  @Patch('templates/:id')
  updateTemplate(@Param('id') id: string, @Body() dto: UpdateNotificationTemplateDto) {
    return this.svc.updateTemplate(id, dto);
  }

  @Delete('templates/:id')
  deleteTemplate(@Param('id') id: string) { return this.svc.deleteTemplate(id); }

  @Get('broadcasts')
  getBroadcasts(@Query('page') page = 1, @Query('pageSize') pageSize = 20) {
    return this.svc.findBroadcasts(Number(page), Number(pageSize));
  }

  @Get('broadcasts/:id')
  getBroadcast(@Param('id') id: string) { return this.svc.findBroadcast(id); }

  @Post('broadcast')
  createBroadcast(@CurrentUser() user: CurrentUserPayload, @Body() dto: CreateBroadcastDto) {
    return this.svc.createBroadcast(user.userId, dto);
  }

  @Post('broadcasts/:id/cancel')
  cancelBroadcast(@Param('id') id: string) { return this.svc.cancelBroadcast(id); }

  @Post('audience/estimate')
  estimateAudience(@Body() dto: EstimateAudienceDto) { return this.svc.estimateAudience(dto.filters); }
}
