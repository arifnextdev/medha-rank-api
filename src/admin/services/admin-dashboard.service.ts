import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CacheService } from '../../common/services/cache.service';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { QUEUES } from '../../queues/queue.constants';

@Injectable()
export class AdminDashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
    @InjectQueue(QUEUES.EMAIL) private emailQueue: Queue,
    @InjectQueue(QUEUES.NOTIFICATION) private notificationQueue: Queue,
    @InjectQueue(QUEUES.ANALYTICS) private analyticsQueue: Queue,
  ) {}

  private sinceDate(range: string): Date {
    const now = new Date();
    switch (range) {
      case '7d':  return new Date(now.getTime() - 7  * 86400_000);
      case '14d': return new Date(now.getTime() - 14 * 86400_000);
      case '90d': return new Date(now.getTime() - 90 * 86400_000);
      case '12m': return new Date(now.getTime() - 365 * 86400_000);
      case '24m': return new Date(now.getTime() - 730 * 86400_000);
      case '60d': return new Date(now.getTime() - 60 * 86400_000);
      case '180d': return new Date(now.getTime() - 180 * 86400_000);
      default:    return new Date(now.getTime() - 30 * 86400_000); // 30d
    }
  }

  async getDashboard(range = '30d') {
    const since = this.sinceDate(range);
    const prevRange = range === '7d' ? '14d' : range === '90d' ? '180d' : range === '12m' ? '24m' : '60d';
    const prevSince = this.sinceDate(prevRange);

    const [
      totalUsers, totalUsersPrev,
      activeUsers,
      paidUsers, paidUsersPrev,
      newSignups, newSignupsPrev,
      totalBlogs,
      pendingComments,
      recentActivity,
      recentUsers,
      recentPayments,
      viewsTotal,
      signupsOverTime,
      revenueOverTime,
      paymentMethodMix,
      planDistribution,
      activeSubscriptions,
    ] = await Promise.all([
      // Users
      this.prisma.user.count({ where: { deletedAt: null, createdAt: { lte: new Date() } } }),
      this.prisma.user.count({ where: { deletedAt: null, createdAt: { lte: since } } }),
      this.prisma.user.count({ where: { status: 'ACTIVE', deletedAt: null } }),
      this.prisma.subscription.count({ where: { status: 'ACTIVE' } }),
      this.prisma.subscription.count({ where: { status: 'ACTIVE', createdAt: { lte: since } } }),
      this.prisma.user.count({ where: { deletedAt: null, createdAt: { gte: since } } }),
      this.prisma.user.count({ where: { deletedAt: null, createdAt: { gte: prevSince, lt: since } } }),
      
      // Content
      this.prisma.blog.count({ where: { deletedAt: null } }),
      this.prisma.blogComment.count({ where: { status: 'PENDING', deletedAt: null } }),
      
      // Lists
      this.prisma.auditLog.findMany({
        orderBy: { createdAt: 'desc' },
        take: 20,
        include: { user: { select: { id: true, name: true, roles: { select: { role: { select: { name: true } } } } } } },
      }),
      this.prisma.user.findMany({
        where: { deletedAt: null },
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: { id: true, name: true, email: true, status: true, createdAt: true },
      }),
      this.prisma.payment.findMany({
        where: { status: 'SUCCEEDED' },
        orderBy: { createdAt: 'desc' },
        take: 10,
        include: { user: { select: { name: true, email: true } } },
      }),

      // Analytics
      this.prisma.blogView.count({ where: { createdAt: { gte: since } } }),
      
      // Charts
      this.prisma.user.groupBy({
        by: ['createdAt'],
        where: { createdAt: { gte: since }, deletedAt: null },
        _count: true,
      }),
      this.prisma.payment.groupBy({
        by: ['createdAt'],
        where: { status: 'SUCCEEDED', createdAt: { gte: since } },
        _sum: { amount: true },
      }),
      this.prisma.payment.groupBy({
        by: ['provider'],
        where: { status: 'SUCCEEDED', createdAt: { gte: since } },
        _count: true,
        _sum: { amount: true },
      }),
      this.prisma.subscription.groupBy({
        by: ['planId'],
        where: { status: 'ACTIVE' },
        _count: true,
      }),
      
      // MRR Calculation Helper
      this.prisma.subscription.findMany({
        where: { status: 'ACTIVE' },
        include: { plan: true },
      }),
    ]);

    const deltaPct = (curr: number, prev: number) =>
      prev === 0 ? 0 : Math.round(((curr - prev) / prev) * 1000) / 10;

    // Calculate MRR
    let mrr = 0;
    for (const sub of activeSubscriptions) {
      const amount = sub.plan.amount;
      if (sub.plan.interval === 'MONTH') mrr += amount;
      else if (sub.plan.interval === 'YEAR') mrr += Math.round(amount / 12);
    }

    // Map plans for distribution
    const plans = await this.prisma.plan.findMany({ select: { id: true, name: true } });
    const planMap = new Map(plans.map((p: any) => [p.id, p.name]));

    const [emailQHealth, notifQHealth, analyticsQHealth] = await Promise.all([
      this.getQueueHealth(QUEUES.EMAIL, this.emailQueue),
      this.getQueueHealth(QUEUES.NOTIFICATION, this.notificationQueue),
      this.getQueueHealth(QUEUES.ANALYTICS, this.analyticsQueue),
    ]);

    return {
      kpis: {
        totalUsers:     { value: totalUsers,  deltaPct: deltaPct(totalUsers, totalUsersPrev) },
        activeUsers:    { value: activeUsers,  deltaPct: 0 },
        newSignups:     { value: newSignups,   deltaPct: deltaPct(newSignups, newSignupsPrev) },
        paidUsers:      { value: paidUsers,    deltaPct: deltaPct(paidUsers, paidUsersPrev) },
        mrr:            { value: mrr,          deltaPct: 0 },
        arr:            { value: mrr * 12,     deltaPct: 0 },
        conversionRate: { value: totalUsers > 0 ? Math.round((paidUsers / totalUsers) * 1000) / 10 : 0, deltaPct: 0 },
        churnRate:      { value: 0,            deltaPct: 0 },
        openTickets:    { value: 0,            deltaPct: 0 },
        totalBlogs:     { value: totalBlogs,  deltaPct: 0 },
        pendingComments:{ value: pendingComments, deltaPct: 0 },
        pageViews:      { value: viewsTotal,  deltaPct: 0 },
      },
      charts: {
        signupsOverTime: signupsOverTime.map((g: any) => ({
          date: (g.createdAt as Date).toISOString().split('T')[0],
          value: g._count,
        })),
        revenueOverTime: revenueOverTime.map((g: any) => ({
          date: (g.createdAt as Date).toISOString().split('T')[0],
          value: g._sum.amount ?? 0,
        })),
        paymentMethodMix: paymentMethodMix.map((g: any) => ({
          method: g.provider,
          count: g._count,
          amount: g._sum.amount ?? 0,
        })),
        planDistribution: planDistribution.map((g: any) => ({
          plan: planMap.get(g.planId) ?? 'Unknown',
          count: g._count,
        })),
      },
      activity: recentActivity.map((a: any) => ({
        id: a.id,
        actor: a.user ? { id: a.user.id, name: a.user.name, role: a.user.roles[0]?.role.name ?? 'USER' } : null,
        action: a.action,
        entity: a.entity,
        entityId: a.entityId,
        changes: a.changes,
        ip: a.ip,
        createdAt: a.createdAt,
      })),
      recentUsers,
      recentPayments: recentPayments.map((p: any) => ({
        id: p.id,
        userName: p.user.name,
        userEmail: p.user.email,
        amount: p.amount,
        currency: p.currency,
        status: p.status,
        provider: p.provider,
        createdAt: p.createdAt,
      })),
      queueHealth: [emailQHealth, notifQHealth, analyticsQHealth],
      systemAlerts: this.buildSystemAlerts([emailQHealth, notifQHealth, analyticsQHealth]),
    };
  }

  private async getQueueHealth(name: string, queue: Queue) {
    const [waiting, active, failed, delayed, completed] = await Promise.all([
      queue.getWaitingCount(),
      queue.getActiveCount(),
      queue.getFailedCount(),
      queue.getDelayedCount(),
      queue.getCompletedCount(),
    ]);
    return { name, waiting, active, failed, delayed, completed };
  }

  private buildSystemAlerts(queues: { name: string; failed: number }[]) {
    const alerts: { level: string; code: string; message: string }[] = [];
    for (const q of queues) {
      if (q.failed > 10) {
        alerts.push({ level: 'warning', code: 'queue.failed_threshold', message: `${q.name} queue has ${q.failed} failed jobs` });
      }
    }
    return alerts;
  }

  // Keep legacy method for backwards compat
  async getDashboardStats() {
    return this.getDashboard('30d');
  }

  async getRecentActivities() {
    return this.prisma.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 50 });
  }

  async getAnalytics() {
    const since = this.sinceDate('30d');
    const [totalViews, topBlogs] = await Promise.all([
      this.prisma.blogView.count({ where: { createdAt: { gte: since } } }),
      this.prisma.blog.findMany({
        where: { status: 'PUBLISHED', deletedAt: null },
        orderBy: { viewCount: 'desc' },
        take: 10,
        select: { id: true, title: true, slug: true, viewCount: true, commentCount: true },
      }),
    ]);
    return { totalViews, topBlogs };
  }
}
