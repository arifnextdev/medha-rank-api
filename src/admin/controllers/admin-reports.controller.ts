import { Body, Controller, Delete, Get, NotFoundException, Param, Post, Query, Res, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser, CurrentUserPayload } from '../../common/decorators/current-user.decorator';
import { AdminReportsService } from '../services/admin-reports.service';
import { Response } from 'express';
import * as fs from 'fs';
import * as path from 'path';

@ApiTags('Admin - Reports')
@ApiBearerAuth('JWT-auth')
@Controller('admin/reports')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('SUPER_ADMIN', 'ADMIN', 'SUPPORT')
export class AdminReportsController {
  constructor(private readonly svc: AdminReportsService) {}

  @Post()
  createReport(
    @CurrentUser() user: CurrentUserPayload,
    @Body() dto: { type: string; format: 'CSV' | 'XLSX' | 'PDF'; filters?: object; columns?: string[] },
  ) {
    return this.svc.createReport(user.userId, dto);
  }

  @Get()
  getReports(
    @CurrentUser() user: CurrentUserPayload,
    @Query('status') status?: string,
    @Query('type') type?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const isSuperAdmin = (user.roles ?? []).includes('SUPER_ADMIN');
    return this.svc.findAll(user.userId, isSuperAdmin, { status, type, page, limit });
  }

  @Get('stats')
  getStats(
    @CurrentUser() user: CurrentUserPayload,
    @Query('range') range?: string,
  ) {
    const isSuperAdmin = (user.roles ?? []).includes('SUPER_ADMIN');
    return this.svc.getStats(user.userId, isSuperAdmin, range);
  }

  @Get(':id/download')
  async downloadReport(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    const isSuperAdmin = (user.roles ?? []).includes('SUPER_ADMIN');
    const report = await this.svc.findOne(id, user.userId, isSuperAdmin);

    if (report.status !== 'READY' || !report.downloadKey) {
      throw new NotFoundException('Report file is not ready for download');
    }

    const filePath = path.join(process.cwd(), report.downloadKey);
    if (!fs.existsSync(filePath)) {
      throw new NotFoundException('Report file not found on disk');
    }

    const ext = report.format.toLowerCase();
    const fileName = `${report.type}_${report.format}_${id}.${ext}`;
    const mimeType = this.svc.getMimeType(report.format);

    res.set({
      'Content-Type': mimeType,
      'Content-Disposition': `attachment; filename="${fileName}"`,
    });
    fs.createReadStream(filePath).pipe(res);
  }

  @Get(':id')
  getReport(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') id: string,
  ) {
    const isSuperAdmin = (user.roles ?? []).includes('SUPER_ADMIN');
    return this.svc.findOne(id, user.userId, isSuperAdmin);
  }

  @Delete(':id')
  deleteReport(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') id: string,
  ) {
    const isSuperAdmin = (user.roles ?? []).includes('SUPER_ADMIN');
    return this.svc.deleteReport(id, user.userId, isSuperAdmin);
  }
}
