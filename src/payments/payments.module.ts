import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { ConfigModule } from '@nestjs/config';

import { PrismaModule } from '../prisma/prisma.module';
import { InfraPaymentsModule } from '../infra/payments/infra-payments.module';
import { QUEUES } from '../queues/queue.constants';

import { PaymentsService } from './payments.service';
import { SubscriptionService } from './subscription.service';
import { PaymentController } from './controllers/payment.controller';
import { PaymentWebhookController } from './controllers/payment-webhook.controller';
import { BillingProcessor } from '../queues/processors/billing.processor';

@Module({
  imports: [
    PrismaModule,
    ConfigModule,
    InfraPaymentsModule,
    BullModule.registerQueue({ name: QUEUES.BILLING }),
  ],
  controllers: [PaymentController, PaymentWebhookController],
  providers: [PaymentsService, SubscriptionService, BillingProcessor],
  exports: [PaymentsService, SubscriptionService],
})
export class PaymentsModule {}
