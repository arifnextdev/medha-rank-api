import { Request } from 'express';

export interface InitCheckoutInput {
  amount: number;
  currency: string;
  orderId: string;
  userId: string;
  customerPhone?: string;
  customerName?: string;
  customerEmail?: string;
  successUrl: string;
  failUrl: string;
  cancelUrl: string;
  ipnUrl?: string;
  description?: string;
}

export interface PaymentEvent {
  status: 'succeeded' | 'failed' | 'pending';
  providerRef: string;
  amount: number;
  currency: string;
  method?: string;
  customerPhone?: string;
  raw: Record<string, unknown>;
}

export interface RefundInput {
  providerRef: string;
  amount: number;
  reason?: string;
}

export type PaymentProviderCode = 'sslcommerz' | 'bkash' | 'nagad' | 'manual';

export interface PaymentProvider {
  readonly code: PaymentProviderCode;
  initCheckout(input: InitCheckoutInput): Promise<{ checkoutUrl: string; providerRef: string }>;
  verifyTransaction(providerRef: string): Promise<PaymentEvent>;
  verifyCallback(req: Request): Promise<PaymentEvent>;
  refund(input: RefundInput): Promise<{ refundRef: string; status: 'pending' | 'done' }>;
}
