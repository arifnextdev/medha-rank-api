import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { PrismaService } from '../../prisma/prisma.service';

@ApiTags('Admin - Audit Logs')
@ApiBearerAuth('JWT-auth')
@Controller('admin/audit-logs')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('SUPER_ADMIN', 'ADMIN', 'SUPPORT')
export class AdminAuditLogsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async getAuditLogs(
    @Query('page') page = 1,
    @Query('pageSize') pageSize = 20,
    @Query('actorId') actorId?: string,
    @Query('entity') entity?: string,
    @Query('entityId') entityId?: string,
    @Query('action') action?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const p = Number(page), ps = Math.min(Number(pageSize), 100);
    const where = {
      ...(actorId ? { userId: actorId } : {}),
      ...(entity ? { entity: { contains: entity, mode: 'insensitive' as const } } : {}),
      ...(entityId ? { entityId } : {}),
      ...(action ? { action: { contains: action, mode: 'insensitive' as const } } : {}),
      ...(from || to ? { createdAt: { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(to) } : {}) } } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where, orderBy: { createdAt: 'desc' }, skip: (p-1)*ps, take: ps,
        include: { user: { select: { id: true, name: true, email: true } } },
      }),
      this.prisma.auditLog.count({ where }),
    ]);
    return { items, total, page: p, pageSize: ps, hasMore: p * ps < total };
  }

  @Get('stats')
  async getStats(
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const where = {
      ...(from || to ? { createdAt: { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(to) } : {}) } } : {}),
    };

    const [total, actors, entities, critical] = await Promise.all([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.groupBy({ by: ['userId'], where }),
      this.prisma.auditLog.groupBy({ by: ['entity'], where }),
      this.prisma.auditLog.count({
        where: {
          ...where,
          action: { in: ['DELETE', 'FAILED_LOGIN', 'UNAUTHORIZED_ACCESS'] }
        }
      }),
    ]);

    return {
      total,
      uniqueActors: actors.length,
      uniqueEntities: entities.length,
      criticalActions: critical,
    };
  }

  @Get(':id')
  getOne(@Param('id') id: string) {
    return this.prisma.auditLog.findUniqueOrThrow({
      where: { id },
      include: { user: { select: { id: true, name: true, email: true } } },
    });
  }
}
