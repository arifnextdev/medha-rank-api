import { Injectable } from '@nestjs/common';
import { Request } from 'express';
import {
  PaymentProvider,
  InitCheckoutInput,
  PaymentEvent,
  RefundInput,
} from '../payment-provider.interface';

/**
 * Manual provider for bank transfers, cash, or admin-confirmed payments.
 * Payments stay PENDING until an admin confirms them via /admin/billing/payments/:id/confirm.
 */
@Injectable()
export class ManualProvider implements PaymentProvider {
  readonly code = 'manual' as const;

  async initCheckout(input: InitCheckoutInput): Promise<{ checkoutUrl: string; providerRef: string }> {
    const providerRef = `MANUAL-${input.orderId}-${Date.now()}`;
    return {
      checkoutUrl: `${input.successUrl}?manual=true&ref=${providerRef}`,
      providerRef,
    };
  }

  async verifyTransaction(providerRef: string): Promise<PaymentEvent> {
    return { status: 'pending', providerRef, amount: 0, currency: 'BDT', method: 'manual', raw: {} };
  }

  async verifyCallback(_req: Request): Promise<PaymentEvent> {
    const ref = (_req.query['ref'] as string) ?? 'MANUAL';
    return { status: 'pending', providerRef: ref, amount: 0, currency: 'BDT', method: 'manual', raw: {} };
  }

  async refund(input: RefundInput): Promise<{ refundRef: string; status: 'pending' | 'done' }> {
    return { refundRef: `REFUND-${input.providerRef}`, status: 'pending' };
  }
}
