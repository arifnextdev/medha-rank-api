import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { PaymentsService } from '../../payments/payments.service';
import { SubscriptionService } from '../../payments/subscription.service';

@Injectable()
export class AdminBillingService {
  private readonly db: any;

  constructor(
    private readonly prisma: PrismaService,
    private readonly paymentsService: PaymentsService,
    private readonly subscriptionService: SubscriptionService,
  ) {
    this.db = prisma as any;
  }

  // ==================== Plans ====================

  getPlans() {
    return this.subscriptionService.getPlans(true);
  }

  getPlan(id: string) {
    return this.subscriptionService.getPlan(id);
  }

  createPlan(dto: Parameters<SubscriptionService['createPlan']>[0]) {
    return this.subscriptionService.createPlan(dto);
  }

  updatePlan(id: string, dto: Parameters<SubscriptionService['updatePlan']>[1]) {
    return this.subscriptionService.updatePlan(id, dto);
  }

  deletePlan(id: string) {
    return this.subscriptionService.deletePlan(id);
  }

  // ==================== Subscriptions ====================

  async getAllSubscriptions(page = 1, pageSize = 20, status?: string) {
    const skip = (page - 1) * pageSize;
    const where = status ? { status: status as any } : {};
    const [total, items] = await Promise.all([
      this.db.subscription.count({ where }),
      this.db.subscription.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: pageSize,
        include: {
          user: { select: { id: true, name: true, email: true } },
          plan: { select: { name: true, amount: true, currency: true, interval: true } },
        },
      }),
    ]);
    return { total, page, pageSize, items };
  }

  async cancelUserSubscription(subscriptionId: string, immediately: boolean) {
    const sub = await this.db.subscription.findUnique({ where: { id: subscriptionId } });
    if (!sub) throw new NotFoundException('Subscription not found');
    return this.subscriptionService.cancelSubscription(sub.userId, immediately);
  }

  // ==================== Payments ====================

  async getAllPayments(page = 1, pageSize = 20, filters: {
    status?: string;
    provider?: string;
    userId?: string;
    from?: string;
    to?: string;
  } = {}) {
    const skip = (page - 1) * pageSize;
    const where: any = {};
    if (filters.status) where.status = filters.status;
    if (filters.provider) where.provider = filters.provider.toUpperCase();
    if (filters.userId) where.userId = filters.userId;
    if (filters.from || filters.to) {
      where.createdAt = {
        ...(filters.from ? { gte: new Date(filters.from) } : {}),
        ...(filters.to ? { lte: new Date(filters.to) } : {}),
      };
    }

    const [total, items] = await Promise.all([
      this.db.payment.count({ where }),
      this.db.payment.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: pageSize,
        include: {
          user: { select: { id: true, name: true, email: true } },
          subscription: { select: { plan: { select: { name: true } } } },
          refunds: true,
        },
      }),
    ]);
    return { total, page, pageSize, items };
  }

  async getPayment(id: string) {
    const payment = await this.db.payment.findUnique({
      where: { id },
      include: {
        user: { select: { id: true, name: true, email: true } },
        subscription: { select: { plan: true } },
        refunds: true,
      },
    });
    if (!payment) throw new NotFoundException('Payment not found');
    return payment;
  }

  async refundPayment(paymentId: string, amount: number, reason: string, adminId: string) {
    return this.paymentsService.refundPayment(paymentId, amount, reason, adminId);
  }

  async confirmManualPayment(paymentId: string, adminId: string) {
    const payment = await this.db.payment.findUnique({ where: { id: paymentId } });
    if (!payment) throw new NotFoundException('Payment not found');
    if (payment.provider !== 'MANUAL') throw new BadRequestException('Only MANUAL payments can be confirmed this way');
    if (payment.status !== 'PENDING') throw new BadRequestException('Payment is not in PENDING state');

    const updated = await this.db.payment.update({
      where: { id: paymentId },
      data: { status: 'SUCCEEDED', paidAt: new Date() },
    });

    if (payment.subscriptionId) {
      const sub = await this.db.subscription.findUnique({ where: { id: payment.subscriptionId } });
      if (sub) {
        const plan = await this.db.plan.findUnique({ where: { id: sub.planId } });
        if (plan) {
          const now = new Date();
          const periodEnd = new Date(now);
          if (plan.interval === 'MONTH') periodEnd.setMonth(periodEnd.getMonth() + plan.intervalCount);
          else if (plan.interval === 'YEAR') periodEnd.setFullYear(periodEnd.getFullYear() + plan.intervalCount);
          else periodEnd.setFullYear(periodEnd.getFullYear() + 100);

          await this.db.subscription.update({
            where: { id: payment.subscriptionId },
            data: {
              status: 'ACTIVE',
              currentPeriodStart: now,
              currentPeriodEnd: periodEnd,
              lastPaymentId: paymentId,
            },
          });
        }
      }
    }

    return { payment: updated, confirmedBy: adminId };
  }

  // ==================== Revenue Stats ====================

  async getRevenueStats(range: '7d' | '30d' | '90d' | '6m' | '12m' | '2y' | 'all' = '30d') {
    const now = new Date();
    const from = new Date();
    if (range === '7d') from.setDate(from.getDate() - 7);
    else if (range === '30d') from.setDate(from.getDate() - 30);
    else if (range === '90d') from.setDate(from.getDate() - 90);
    else if (range === '6m') from.setMonth(from.getMonth() - 6);
    else if (range === '12m') from.setFullYear(from.getFullYear() - 1);
    else if (range === '2y') from.setFullYear(from.getFullYear() - 2);
    else if (range === 'all') from.setFullYear(2000);
    else from.setDate(from.getDate() - 30);

    const prevFrom = new Date(from);
    if (range === '7d') prevFrom.setDate(prevFrom.getDate() - 7);
    else if (range === '30d') prevFrom.setDate(prevFrom.getDate() - 30);
    else if (range === '90d') prevFrom.setDate(prevFrom.getDate() - 90);
    else if (range === '6m') prevFrom.setMonth(prevFrom.getMonth() - 6);
    else if (range === '12m') prevFrom.setFullYear(prevFrom.getFullYear() - 1);
    else if (range === '2y') prevFrom.setFullYear(prevFrom.getFullYear() - 2);
    else prevFrom.setFullYear(prevFrom.getFullYear() - 1);

    const [
      totalRevenue,
      successfulPayments,
      refundedAmount,
      activeSubscriptions,
      byProvider,
      failedPayments,
      pendingPayments,
      prevTotalRevenue,
      prevFailedPayments,
      avgSettleData
    ] = await Promise.all([
      this.db.payment.aggregate({
        where: { status: 'SUCCEEDED', paidAt: { gte: from } },
        _sum: { amount: true },
        _count: true,
      }),
      this.db.payment.count({ where: { status: 'SUCCEEDED', paidAt: { gte: from } } }),
      this.db.refund.aggregate({
        where: { createdAt: { gte: from }, status: 'DONE' },
        _sum: { amount: true },
        _count: true,
      }),
      this.db.subscription.count({ where: { status: { in: ['ACTIVE', 'TRIALING'] } } }),
      this.db.payment.groupBy({
        by: ['provider'],
        where: { status: 'SUCCEEDED', paidAt: { gte: from } },
        _sum: { amount: true },
        _count: true,
      }),
      this.db.payment.count({ where: { status: 'FAILED', createdAt: { gte: from } } }),
      this.db.payment.count({ where: { status: 'PENDING', createdAt: { gte: from } } }),
      this.db.payment.aggregate({
        where: { status: 'SUCCEEDED', paidAt: { gte: prevFrom, lt: from } },
        _sum: { amount: true },
      }),
      this.db.payment.count({ where: { status: 'FAILED', createdAt: { gte: prevFrom, lt: from } } }),
      this.db.payment.findMany({
        where: { status: 'SUCCEEDED', paidAt: { gte: from } },
        select: { createdAt: true, paidAt: true, amount: true },
      }),
    ]);

    // Calculate revenue growth %
    const currRev = totalRevenue._sum.amount ?? 0;
    const prevRev = prevTotalRevenue._sum.amount ?? 0;
    const revenueGrowth = prevRev === 0 ? 100 : ((currRev - prevRev) / prevRev) * 100;

    // Calculate failed growth
    const failedGrowth = failedPayments - prevFailedPayments;

    // Calculate avg settle time in minutes
    let avgSettleMinutes = 0;
    if (avgSettleData.length > 0) {
      const totalSettleMs = avgSettleData.reduce((acc: number, p: any) => {
        if (!p.paidAt) return acc;
        return acc + (new Date(p.paidAt).getTime() - new Date(p.createdAt).getTime());
      }, 0);
      avgSettleMinutes = Math.round(totalSettleMs / avgSettleData.length / 60000);
    }

    return {
      range,
      totalRevenuePaisa: currRev,
      totalRevenueBDT: (currRev / 100).toFixed(2),
      revenueGrowth: revenueGrowth.toFixed(1),
      successfulPayments,
      refundedAmountBDT: ((refundedAmount._sum.amount ?? 0) / 100).toFixed(2),
      refundCount: refundedAmount._count ?? 0,
      activeSubscriptions,
      failedPayments,
      failedGrowth,
      pendingPayments,
      avgSettleMinutes,
      dailyRevenue: formatDailyRevenue(avgSettleData, from),
      byProvider: byProvider.map((p: any) => ({
        provider: p.provider,
        count: p._count,
        amountBDT: ((p._sum.amount ?? 0) / 100).toFixed(2),
        percentage: currRev > 0 ? (((p._sum.amount ?? 0) / currRev) * 100).toFixed(1) : "0",
      })),
    };
  }

  async syncPendingPayments() {
    const pendingPayments = await this.db.payment.findMany({
      where: { status: 'PENDING', provider: { not: 'MANUAL' } },
      select: { id: true, userId: true },
    });

    const results = {
      total: pendingPayments.length,
      updated: 0,
      failed: 0,
    };

    for (const payment of pendingPayments) {
      try {
        await this.paymentsService.verifyPayment(payment.id, payment.userId);
        results.updated++;
      } catch (error) {
        results.failed++;
      }
    }

    return results;
  }
}

function formatDailyRevenue(payments: any[], from: Date) {
  const daily: Record<string, number> = {};
  const now = new Date();
  
  // Initialize all days in range with 0
  let current = new Date(from);
  while (current <= now) {
    const day = current.toISOString().split('T')[0];
    if (day) {
      daily[day] = 0;
    }
    current.setDate(current.getDate() + 1);
  }

  // Aggregate payments
  payments.forEach((p) => {
    if (!p.paidAt) return;
    const day = new Date(p.paidAt).toISOString().split('T')[0];
    if (day && daily[day] !== undefined) {
      daily[day] += (p.amount ?? 0);
    }
  });

  return Object.entries(daily).map(([date, value]) => ({
    date,
    value: (value / 100).toFixed(2),
  }));
}
