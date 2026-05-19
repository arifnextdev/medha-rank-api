import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { CurrentUser, CurrentUserPayload } from '../../common/decorators/current-user.decorator';
import { AdminMeService } from '../services/admin-me.service';

@ApiTags('Admin - Me')
@ApiBearerAuth('JWT-auth')
@Controller('admin/me')
@UseGuards(JwtAuthGuard)
export class AdminMeController {
  constructor(private readonly svc: AdminMeService) {}

  @Get()
  getMe(@CurrentUser() user: CurrentUserPayload) {
    return this.svc.getMe(user.userId);
  }

  @Patch()
  updateMe(@CurrentUser() user: CurrentUserPayload, @Body() dto: { name?: string; phone?: string; avatar?: string }) {
    return this.svc.updateMe(user.userId, dto);
  }

  @Post('change-password')
  changePassword(@CurrentUser() user: CurrentUserPayload, @Body() dto: { currentPassword: string; newPassword: string }) {
    return this.svc.changePassword(user.userId, dto.currentPassword, dto.newPassword);
  }

  @Get('sessions')
  getSessions(@CurrentUser() user: CurrentUserPayload) {
    return this.svc.getSessions(user.userId);
  }

  @Delete('sessions/:id')
  revokeSession(@CurrentUser() user: CurrentUserPayload, @Param('id') id: string) {
    return this.svc.revokeSession(user.userId, id);
  }

  @Post('sessions/revoke-all')
  revokeAllSessions(@CurrentUser() user: CurrentUserPayload) {
    return this.svc.revokeAllSessions(user.userId);
  }
}
