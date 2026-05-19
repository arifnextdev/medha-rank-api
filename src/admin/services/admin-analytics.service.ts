import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class AdminAnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  private since(range: string): Date {
    const now = new Date();
    switch (range) {
      case '7d':  return new Date(now.getTime() - 7  * 86400_000);
      case '90d': return new Date(now.getTime() - 90 * 86400_000);
      case '12m': return new Date(now.getTime() - 365 * 86400_000);
      default:    return new Date(now.getTime() - 30 * 86400_000);
    }
  }

  async getTraffic(range = '30d') {
    const since = this.since(range);
    const [total, overTime, topPages] = await Promise.all([
      this.prisma.blogView.count({ where: { createdAt: { gte: since } } }),
      this.prisma.blogView.groupBy({ by: ['createdAt'], where: { createdAt: { gte: since } }, _count: true }),
      this.prisma.blog.findMany({
        where: { status: 'PUBLISHED', deletedAt: null },
        orderBy: { viewCount: 'desc' },
        take: 10,
        select: { id: true, title: true, slug: true, viewCount: true },
      }),
    ]);
    return {
      totals: { pageviews: total },
      overTime: overTime.map((g) => ({ date: g.createdAt.toISOString().split('T')[0], pageviews: g._count })),
      topPages,
    };
  }

  async getContent(range = '30d') {
    const [topBlogs, topCategories] = await Promise.all([
      this.prisma.blog.findMany({
        where: { status: 'PUBLISHED', deletedAt: null },
        orderBy: { viewCount: 'desc' },
        take: 10,
        select: { id: true, title: true, slug: true, viewCount: true, commentCount: true, likeCount: true },
      }),
      this.prisma.category.findMany({
        orderBy: { blogs: { _count: 'desc' } },
        take: 10,
        select: { id: true, name: true, slug: true, _count: { select: { blogs: true } } },
      }),
    ]);
    return { topBlogs, topCategories };
  }

  async getUsers(range = '30d') {
    const since = this.since(range);
    const [newSignups, totalActive, byStatus, overTime] = await Promise.all([
      this.prisma.user.count({ where: { createdAt: { gte: since }, deletedAt: null } }),
      this.prisma.user.count({ where: { status: 'ACTIVE', deletedAt: null } }),
      this.prisma.user.groupBy({ by: ['status'], where: { deletedAt: null }, _count: true }),
      this.prisma.user.groupBy({
        by: ['createdAt'],
        where: { createdAt: { gte: since }, deletedAt: null },
        _count: true,
      }),
    ]);
    return {
      newSignups: { value: newSignups },
      activeUsers: { value: totalActive },
      byStatus: byStatus.map((s) => ({ status: s.status, count: s._count })),
      overTime: overTime.map((g) => ({ date: g.createdAt.toISOString().split('T')[0], count: g._count })),
    };
  }

  async getRevenue(range = '30d') {
    // Phase 5 stub — returns nulls until payment module is built
    return { mrr: null, arr: null, arpu: null, churnRate: null, note: 'Payment module (Phase 5) not yet implemented' };
  }
}
