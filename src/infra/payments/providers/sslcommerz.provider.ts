import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';
import { createHash } from 'crypto';
import {
  PaymentProvider,
  InitCheckoutInput,
  PaymentEvent,
  RefundInput,
} from '../payment-provider.interface';

@Injectable()
export class SslcommerzProvider implements PaymentProvider {
  readonly code = 'sslcommerz' as const;
  private readonly logger = new Logger(SslcommerzProvider.name);

  private readonly isLive: boolean;
  private readonly baseUrl: string;

  constructor(private readonly config: ConfigService) {
    this.isLive = config.get('SSLCOMMERZ_IS_LIVE', 'false') === 'true';
    this.baseUrl = this.isLive
      ? 'https://securepay.sslcommerz.com'
      : 'https://sandbox.sslcommerz.com';
  }

  private get storeId(): string {
    const v = this.config.get<string>('SSLCOMMERZ_STORE_ID');
    if (!v) throw new ServiceUnavailableException('SSLCommerz is not configured: SSLCOMMERZ_STORE_ID missing');
    return v;
  }

  private get storePass(): string {
    const v = this.config.get<string>('SSLCOMMERZ_STORE_PASS');
    if (!v) throw new ServiceUnavailableException('SSLCommerz is not configured: SSLCOMMERZ_STORE_PASS missing');
    return v;
  }

  async initCheckout(input: InitCheckoutInput): Promise<{ checkoutUrl: string; providerRef: string }> {
    const params = new URLSearchParams({
      store_id: this.storeId,
      store_passwd: this.storePass,
      total_amount: (input.amount / 100).toFixed(2),
      currency: input.currency || 'BDT',
      tran_id: input.orderId,
      success_url: input.successUrl,
      fail_url: input.failUrl,
      cancel_url: input.cancelUrl,
      ipn_url: input.ipnUrl ?? input.successUrl,
      cus_name: input.customerName ?? 'Customer',
      cus_email: input.customerEmail ?? 'customer@example.com',
      cus_add1: 'Dhaka',
      cus_city: 'Dhaka',
      cus_country: 'Bangladesh',
      cus_phone: input.customerPhone ?? '01700000000',
      shipping_method: 'NO',
      product_name: input.description ?? 'Subscription',
      product_category: 'subscription',
      product_profile: 'non-physical-goods',
      value_a: input.userId,
    });

    const res = await fetch(`${this.baseUrl}/gwprocess/v4/api.php`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
    });

    const data: any = await res.json();
    if (!res.ok || data.status !== 'SUCCESS') {
      throw new ServiceUnavailableException(
        `SSLCommerz init failed: ${data.failedreason ?? data.status ?? 'unknown'}`,
      );
    }

    return { checkoutUrl: data.GatewayPageURL, providerRef: input.orderId };
  }

  async verifyTransaction(providerRef: string): Promise<PaymentEvent> {
    const params = new URLSearchParams({
      store_id: this.storeId,
      store_passwd: this.storePass,
      tran_id: providerRef,
      format: 'json',
    });

    const res = await fetch(
      `${this.baseUrl}/validator/api/merchantTransIDvalidationAPI.php?${params.toString()}`,
    );
    const data: any = await res.json();

    const txn = Array.isArray(data?.element) ? data.element[0] : data;
    return this.mapToEvent(txn ?? {});
  }

  async verifyCallback(req: Request): Promise<PaymentEvent> {
    const body = (req.method === 'POST' ? req.body : req.query) as Record<string, string>;
    const { val_id, tran_id, amount, status: sslStatus } = body;

    if (sslStatus === 'FAILED' || sslStatus === 'CANCELLED') {
      return {
        status: 'failed',
        providerRef: tran_id ?? '',
        amount: Math.round(parseFloat(amount ?? '0') * 100),
        currency: 'BDT',
        method: 'SSLCommerz',
        raw: body,
      };
    }

    if (!val_id) {
      return {
        status: 'pending',
        providerRef: tran_id ?? '',
        amount: Math.round(parseFloat(amount ?? '0') * 100),
        currency: 'BDT',
        raw: body,
      };
    }

    return this.validateById(val_id, tran_id);
  }

  private async validateById(valId: string, tranId?: string): Promise<PaymentEvent> {
    const params = new URLSearchParams({
      store_id: this.storeId,
      store_passwd: this.storePass,
      val_id: valId,
      format: 'json',
    });

    const res = await fetch(
      `${this.baseUrl}/validator/api/validationserverAPI.php?${params.toString()}`,
    );
    const data: any = await res.json();

    const event = this.mapToEvent(data);
    if (tranId && !event.providerRef) event.providerRef = tranId;
    return event;
  }

  async refund(input: RefundInput): Promise<{ refundRef: string; status: 'pending' | 'done' }> {
    const txn = await this.verifyTransaction(input.providerRef);
    const bankTranId = (txn.raw as any)?.bank_tran_id as string | undefined;

    if (!bankTranId) {
      throw new ServiceUnavailableException(
        'SSLCommerz refund failed: bank_tran_id not available for this transaction',
      );
    }

    const params = new URLSearchParams({
      store_id: this.storeId,
      store_passwd: this.storePass,
      bank_tran_id: bankTranId,
      refund_amount: (input.amount / 100).toFixed(2),
      refund_remarks: input.reason ?? 'Customer refund',
      refe_id: createHash('md5')
        .update(`${input.providerRef}-${Date.now()}`)
        .digest('hex')
        .slice(0, 20),
      format: 'json',
    });

    const res = await fetch(
      `${this.baseUrl}/validator/api/merchantTransIDvalidationAPI.php?${params.toString()}`,
    );
    const data: any = await res.json();

    if (!res.ok || (data.APIConnect !== 'DONE' && data.status !== 'success')) {
      throw new ServiceUnavailableException(
        `SSLCommerz refund failed: ${data.errorReason ?? data.status ?? 'unknown'}`,
      );
    }

    return {
      refundRef: data.refund_ref_id ?? data.bank_tran_id ?? bankTranId,
      status: data.status === 'refunded' ? 'done' : 'pending',
    };
  }

  private mapToEvent(data: any): PaymentEvent {
    const statusMap: Record<string, PaymentEvent['status']> = {
      VALID: 'succeeded',
      VALIDATED: 'succeeded',
      FAILED: 'failed',
      CANCELLED: 'failed',
      EXPIRED: 'failed',
      UNATTEMPTED: 'pending',
      INITIATED: 'pending',
    };
    return {
      status: statusMap[data?.status] ?? 'pending',
      providerRef: data?.tran_id ?? '',
      amount: Math.round(parseFloat(data?.amount ?? data?.store_amount ?? '0') * 100),
      currency: data?.currency ?? 'BDT',
      method: data?.card_type ?? 'SSLCommerz',
      customerPhone: data?.value_a,
      raw: data,
    };
  }
}
