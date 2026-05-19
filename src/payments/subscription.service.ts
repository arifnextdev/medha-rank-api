import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class SubscriptionService {
  private readonly logger = new Logger(SubscriptionService.name);
  private readonly db: any;

  constructor(private readonly prisma: PrismaService) {
    this.db = prisma as any;
  }

  async getPlans(includePrivate = false) {
    return this.db.plan.findMany({
      where: includePrivate ? {} : { isPublic: true },
      orderBy: { sortOrder: 'asc' },
    });
  }

  async getPlan(idOrCode: string) {
    const plan = await this.db.plan.findFirst({
      where: { OR: [{ id: idOrCode }, { code: idOrCode }] },
    });
    if (!plan) throw new NotFoundException(`Plan '${idOrCode}' not found`);
    return plan;
  }

  async createSubscription(userId: string, planId: string) {
    const plan = await this.getPlan(planId);

    const existing = await this.db.subscription.findFirst({
      where: { userId, status: { in: ['ACTIVE', 'TRIALING', 'PAST_DUE'] } },
    });
    if (existing) throw new ConflictException('User already has an active subscription');

    const now = new Date();
    const trialEndsAt = plan.trialDays > 0
      ? new Date(now.getTime() + plan.trialDays * 86_400_000)
      : null;

    return this.db.subscription.create({
      data: {
        userId,
        planId: plan.id,
        status: trialEndsAt ? 'TRIALING' : 'PAST_DUE',
        currentPeriodStart: now,
        currentPeriodEnd: trialEndsAt ?? now,
        trialEndsAt,
      },
      include: { plan: true },
    });
  }

  async getActiveSubscription(userId: string) {
    const sub = await this.db.subscription.findFirst({
      where: { userId, status: { in: ['ACTIVE', 'TRIALING', 'PAST_DUE'] } },
      orderBy: { createdAt: 'desc' },
      include: { plan: true },
    });
    return sub ?? null;
  }

  async cancelSubscription(userId: string, immediately = false) {
    const sub = await this.db.subscription.findFirst({
      where: { userId, status: { in: ['ACTIVE', 'TRIALING'] } },
    });
    if (!sub) throw new NotFoundException('No active subscription to cancel');

    if (immediately) {
      return this.db.subscription.update({
        where: { id: sub.id },
        data: { status: 'CANCELED', canceledAt: new Date() },
      });
    }

    return this.db.subscription.update({
      where: { id: sub.id },
      data: { cancelAtPeriodEnd: true },
    });
  }

  async getUserSubscriptions(userId: string) {
    return this.db.subscription.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      include: { plan: { select: { name: true, amount: true, currency: true, interval: true } } },
    });
  }

  async hasActiveSubscription(userId: string): Promise<boolean> {
    const sub = await this.db.subscription.findFirst({
      where: {
        userId,
        status: { in: ['ACTIVE', 'TRIALING'] },
        currentPeriodEnd: { gt: new Date() },
      },
    });
    return !!sub;
  }

  // ==================== Admin Plan Management ====================

  async createPlan(dto: {
    code: string;
    name: string;
    description?: string;
    amount: number;
    currency?: string;
    interval: 'MONTH' | 'YEAR' | 'ONE_TIME';
    intervalCount?: number;
    features: Record<string, unknown>;
    trialDays?: number;
    isPublic?: boolean;
    sortOrder?: number;
  }) {
    return this.db.plan.create({ data: { ...dto, currency: dto.currency ?? 'BDT' } });
  }

  async updatePlan(id: string, dto: Partial<{
    name: string;
    description: string;
    amount: number;
    features: Record<string, unknown>;
    trialDays: number;
    isPublic: boolean;
    sortOrder: number;
  }>) {
    await this.getPlan(id);
    return this.db.plan.update({ where: { id }, data: dto });
  }

  async deletePlan(id: string) {
    await this.getPlan(id);
    const hasActive = await this.db.subscription.count({
      where: { planId: id, status: { in: ['ACTIVE', 'TRIALING', 'PAST_DUE'] } },
    });
    if (hasActive > 0) throw new BadRequestException('Cannot delete a plan with active subscriptions');
    await this.db.plan.delete({ where: { id } });
    return { message: 'Plan deleted' };
  }

  // ==================== Renewal (called by BillingProcessor) ====================

  async getExpiredSubscriptions() {
    return this.db.subscription.findMany({
      where: {
        status: 'ACTIVE',
        currentPeriodEnd: { lt: new Date() },
        cancelAtPeriodEnd: false,
      },
      include: { user: { select: { id: true, email: true, phone: true } }, plan: true },
    });
  }

  async markPastDue(subscriptionId: string) {
    return this.db.subscription.update({
      where: { id: subscriptionId },
      data: { status: 'PAST_DUE' },
    });
  }
}
