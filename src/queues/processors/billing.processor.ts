import { Processor, WorkerHost, OnWorkerEvent } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { QUEUES } from '../queue.constants';
import { SubscriptionService } from '../../payments/subscription.service';
import { PaymentsService } from '../../payments/payments.service';

export const BILLING_JOBS = {
  RENEW_SUBSCRIPTION: 'renew_subscription',
  MARK_PAST_DUE: 'mark_past_due',
  EXPIRE_SUBSCRIPTION: 'expire_subscription',
} as const;

@Processor(QUEUES.BILLING)
export class BillingProcessor extends WorkerHost {
  private readonly logger = new Logger(BillingProcessor.name);

  constructor(
    private readonly subscriptionService: SubscriptionService,
    private readonly paymentsService: PaymentsService,
  ) {
    super();
  }

  async process(job: Job): Promise<unknown> {
    switch (job.name) {
      case BILLING_JOBS.RENEW_SUBSCRIPTION:
        return this.handleRenewal(job);
      case BILLING_JOBS.MARK_PAST_DUE:
        return this.handleMarkPastDue(job);
      case BILLING_JOBS.EXPIRE_SUBSCRIPTION:
        return this.handleExpire(job);
      default:
        this.logger.warn(`Unknown billing job: ${job.name}`);
        return null;
    }
  }

  private async handleRenewal(job: Job<{ subscriptionId: string; userId: string; planId: string; amount: number; provider: string }>) {
    const { subscriptionId, userId, amount, provider } = job.data;
    this.logger.log(`Processing renewal for subscription ${subscriptionId}`);

    try {
      const orderId = `RENEWAL-${subscriptionId}-${Date.now()}`;
      await this.paymentsService.initiatePayment({
        userId,
        subscriptionId,
        provider: provider as any,
        amount,
        orderId,
        description: 'Subscription renewal',
      });
      return { queued: true };
    } catch (error) {
      this.logger.error(`Renewal failed for ${subscriptionId}: ${(error as Error).message}`);
      await this.subscriptionService.markPastDue(subscriptionId);
      throw error;
    }
  }

  private async handleMarkPastDue(job: Job<{ subscriptionId: string }>) {
    await this.subscriptionService.markPastDue(job.data.subscriptionId);
    return { marked: true };
  }

  private async handleExpire(job: Job<{ subscriptionId: string }>) {
    const db = (this.subscriptionService as any).db;
    await db.subscription.update({
      where: { id: job.data.subscriptionId },
      data: { status: 'EXPIRED' },
    });
    return { expired: true };
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job, error: Error) {
    this.logger.error(`Billing job ${job.name}#${job.id} failed: ${error.message}`);
  }
}
