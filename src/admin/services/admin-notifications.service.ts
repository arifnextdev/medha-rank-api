import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class AdminNotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  private get db(): any {
    return this.prisma as any;
  }

  // Templates
  findTemplates(channel?: string) {
    return this.db.notificationTemplate.findMany({
      where: channel ? { channel } : undefined,
      orderBy: { code: 'asc' },
    });
  }

  findTemplate(id: string) {
    return this.db.notificationTemplate.findUniqueOrThrow({ where: { id } });
  }

  createTemplate(dto: { code: string; channel: string; locale?: string; subject?: string; body: string; variables?: string[] }) {
    return this.db.notificationTemplate.create({ data: { ...dto, locale: dto.locale ?? 'en', variables: dto.variables ?? [] } });
  }

  updateTemplate(id: string, dto: Partial<{ subject: string; body: string; variables: string[]; isActive: boolean }>) {
    return this.db.notificationTemplate.update({ where: { id }, data: dto });
  }

  deleteTemplate(id: string) {
    return this.db.notificationTemplate.delete({ where: { id } });
  }

  // Broadcasts
  findBroadcasts(page = 1, pageSize = 20) {
    return this.db.broadcast.findMany({
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
  }

  findBroadcast(id: string) {
    return this.db.broadcast.findUniqueOrThrow({ where: { id } });
  }

  async createBroadcast(adminId: string, dto: {
    title: string; body: string; channels: string[];
    audienceType?: string; audienceFilters?: object; audienceUserIds?: string[];
    scheduleAt?: string; deeplink?: string; templateId?: string;
  }) {
    let estimatedRecipients = 0;
    if (dto.audienceType === 'all' || !dto.audienceType) {
      estimatedRecipients = await this.prisma.user.count({ where: { status: 'ACTIVE', deletedAt: null } });
    } else if (dto.audienceType === 'user_ids') {
      estimatedRecipients = dto.audienceUserIds?.length ?? 0;
    }

    return this.db.broadcast.create({
      data: {
        title: dto.title,
        body: dto.body,
        channels: dto.channels,
        audienceType: dto.audienceType ?? 'all',
        audienceFilters: dto.audienceFilters as any,
        audienceUserIds: dto.audienceUserIds ?? [],
        scheduleAt: dto.scheduleAt ? new Date(dto.scheduleAt) : null,
        deeplink: dto.deeplink,
        templateId: dto.templateId,
        estimatedRecipients,
        status: dto.scheduleAt ? 'SCHEDULED' : 'DRAFT',
        createdBy: adminId,
      },
    });
  }

  async cancelBroadcast(id: string) {
    const bc = await this.db.broadcast.findUniqueOrThrow({ where: { id } });
    if (!['DRAFT', 'SCHEDULED'].includes(bc.status)) {
      throw new Error('Cannot cancel a broadcast that is already sending or sent');
    }
    return this.db.broadcast.update({ where: { id }, data: { status: 'CANCELED', canceledAt: new Date() } });
  }

  async estimateAudience(filters: object) {
    const count = await this.prisma.user.count({ where: { status: 'ACTIVE', deletedAt: null } });
    return { count };
  }
}
