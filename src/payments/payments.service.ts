import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { PaymentProviderRegistry } from '../infra/payments/payment-provider.registry';
import { PaymentProviderCode } from '../infra/payments/payment-provider.interface';
import { Request } from 'express';

type DbPaymentStatus = 'PENDING' | 'SUCCEEDED' | 'FAILED' | 'REFUNDED';
type DbProviderCode = 'SSLCOMMERZ' | 'BKASH' | 'NAGAD' | 'MANUAL';

const PROVIDER_MAP: Record<PaymentProviderCode, DbProviderCode> = {
  sslcommerz: 'SSLCOMMERZ',
  bkash: 'BKASH',
  nagad: 'NAGAD',
  manual: 'MANUAL',
};

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);
  private readonly db: any;

  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: PaymentProviderRegistry,
    private readonly config: ConfigService,
  ) {
    this.db = prisma as any;
  }

  async initiatePayment(input: {
    userId: string;
    subscriptionId?: string;
    provider: PaymentProviderCode;
    amount: number;
    currency?: string;
    customerPhone?: string;
    customerName?: string;
    customerEmail?: string;
    description?: string;
    orderId?: string;
  }) {
    const appUrl = this.config.get('APP_URL', 'http://localhost:8000');
    const orderId = input.orderId ?? `ORD-${Date.now()}-${input.userId.slice(-6)}`;

    const providerAdapter = this.registry.get(input.provider);

    const callbackBase = `${appUrl}/webhooks/payments/callback/${input.provider}`;
    const ipnUrl = `${appUrl}/webhooks/${input.provider}/ipn`;

    const { checkoutUrl, providerRef } = await providerAdapter.initCheckout({
      amount: input.amount,
      currency: input.currency ?? 'BDT',
      orderId,
      userId: input.userId,
      customerPhone: input.customerPhone,
      customerName: input.customerName,
      customerEmail: input.customerEmail,
      successUrl: `${callbackBase}?orderId=${orderId}&result=success`,
      failUrl: `${callbackBase}?orderId=${orderId}&result=failed`,
      cancelUrl: `${callbackBase}?orderId=${orderId}&result=cancelled`,
      ipnUrl,
      description: input.description,
    });

    const payment = await this.db.payment.create({
      data: {
        userId: input.userId,
        subscriptionId: input.subscriptionId,
        provider: PROVIDER_MAP[input.provider],
        providerRef,
        amount: input.amount,
        currency: input.currency ?? 'BDT',
        status: 'PENDING',
        customerPhone: input.customerPhone,
      },
    });

    return { paymentId: payment.id, providerRef, checkoutUrl, orderId };
  }

  async handleCallback(provider: PaymentProviderCode, req: Request) {
    const providerAdapter = this.registry.get(provider);
    const event = await providerAdapter.verifyCallback(req);

    const status: DbPaymentStatus = event.status === 'succeeded' ? 'SUCCEEDED'
      : event.status === 'failed' ? 'FAILED'
      : 'PENDING';

    const existing = await this.db.payment.findFirst({
      where: { providerRef: event.providerRef, provider: PROVIDER_MAP[provider] },
    });

    if (!existing) {
      this.logger.warn(`Payment not found for providerRef: ${event.providerRef}`);
      return { status: 'ignored' };
    }

    await this.db.payment.update({
      where: { id: existing.id },
      data: {
        status,
        method: event.method,
        rawCallback: event.raw as any,
        paidAt: status === 'SUCCEEDED' ? new Date() : null,
      },
    });

    if (status === 'SUCCEEDED' && existing.subscriptionId) {
      await this.activateSubscription(existing.subscriptionId, existing.id);
    }

    return { status, paymentId: existing.id };
  }

  async verifyPayment(paymentId: string, userId: string) {
    const payment = await this.db.payment.findFirst({
      where: { id: paymentId, userId },
    });
    if (!payment) throw new NotFoundException('Payment not found');

    if (payment.status === 'SUCCEEDED') return payment;

    const provider = this.providerCodeFromDb(payment.provider);
    const event = await this.registry.get(provider).verifyTransaction(payment.providerRef);

    const status: DbPaymentStatus = event.status === 'succeeded' ? 'SUCCEEDED'
      : event.status === 'failed' ? 'FAILED'
      : 'PENDING';

    const updated = await this.db.payment.update({
      where: { id: paymentId },
      data: {
        status,
        method: event.method,
        paidAt: status === 'SUCCEEDED' ? new Date() : null,
      },
    });

    if (status === 'SUCCEEDED' && payment.subscriptionId) {
      await this.activateSubscription(payment.subscriptionId, paymentId);
    }

    return updated;
  }

  async refundPayment(paymentId: string, amount: number, reason: string, adminId: string) {
    const payment = await this.db.payment.findUnique({ where: { id: paymentId } });
    if (!payment) throw new NotFoundException('Payment not found');
    if (payment.status !== 'SUCCEEDED') throw new BadRequestException('Only succeeded payments can be refunded');

    const refundable = payment.amount - payment.refundedAmount;
    if (amount > refundable) {
      throw new BadRequestException(`Refund amount exceeds refundable balance (${refundable} paisa)`);
    }

    const provider = this.providerCodeFromDb(payment.provider);
    const { refundRef, status } = await this.registry.get(provider).refund({
      providerRef: payment.providerRef,
      amount,
      reason,
    });

    const refund = await this.db.refund.create({
      data: {
        paymentId,
        amount,
        reason,
        refundRef,
        status: status === 'done' ? 'DONE' : 'PENDING',
        createdBy: adminId,
      },
    });

    await this.db.payment.update({
      where: { id: paymentId },
      data: {
        refundedAmount: payment.refundedAmount + amount,
        status: payment.refundedAmount + amount >= payment.amount ? 'REFUNDED' : 'SUCCEEDED',
      },
    });

    return refund;
  }

  async getPaymentHistory(userId: string, page = 1, pageSize = 20) {
    const skip = (page - 1) * pageSize;
    const [total, items] = await Promise.all([
      this.db.payment.count({ where: { userId } }),
      this.db.payment.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        skip,
        take: pageSize,
        select: {
          id: true, provider: true, method: true, amount: true, currency: true,
          status: true, paidAt: true, createdAt: true,
          subscription: { select: { plan: { select: { name: true } } } },
        },
      }),
    ]);
    return { total, page, pageSize, items };
  }

  private async activateSubscription(subscriptionId: string, lastPaymentId: string) {
    const sub = await this.db.subscription.findUnique({ where: { id: subscriptionId } });
    if (!sub) return;
    const plan = await this.db.plan.findUnique({ where: { id: sub.planId } });
    if (!plan) return;

    const now = new Date();
    const periodEnd = new Date(now);
    if (plan.interval === 'MONTH') periodEnd.setMonth(periodEnd.getMonth() + plan.intervalCount);
    else if (plan.interval === 'YEAR') periodEnd.setFullYear(periodEnd.getFullYear() + plan.intervalCount);
    else periodEnd.setFullYear(periodEnd.getFullYear() + 100);

    await this.db.subscription.update({
      where: { id: subscriptionId },
      data: {
        status: 'ACTIVE',
        currentPeriodStart: now,
        currentPeriodEnd: periodEnd,
        lastPaymentId,
        cancelAtPeriodEnd: false,
      },
    });

    this.logger.log(`Subscription ${subscriptionId} activated until ${periodEnd.toISOString()}`);
  }

  private providerCodeFromDb(dbCode: string): PaymentProviderCode {
    const map: Record<string, PaymentProviderCode> = {
      SSLCOMMERZ: 'sslcommerz',
      BKASH: 'bkash',
      NAGAD: 'nagad',
      MANUAL: 'manual',
    };
    return map[dbCode] ?? 'manual';
  }
}
