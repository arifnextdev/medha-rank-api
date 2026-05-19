import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';
import {
  PaymentProvider,
  InitCheckoutInput,
  PaymentEvent,
  RefundInput,
} from '../payment-provider.interface';

interface BkashToken {
  id_token: string;
  token_type: string;
  expires_in: number;
  expiresAt: number;
}

@Injectable()
export class BkashProvider implements PaymentProvider {
  readonly code = 'bkash' as const;
  private readonly logger = new Logger(BkashProvider.name);

  private readonly baseUrl: string;

  private tokenCache: BkashToken | null = null;

  constructor(private readonly config: ConfigService) {
    const isSandbox = config.get('BKASH_IS_SANDBOX', 'true') !== 'false';
    this.baseUrl = isSandbox
      ? 'https://tokenized.sandbox.bka.sh/v1.2.0-beta/tokenized'
      : 'https://tokenized.pay.bka.sh/v1.2.0-beta/tokenized';
  }

  private credentials() {
    const appKey = this.config.get<string>('BKASH_APP_KEY');
    const appSecret = this.config.get<string>('BKASH_APP_SECRET');
    const username = this.config.get<string>('BKASH_USERNAME');
    const password = this.config.get<string>('BKASH_PASSWORD');
    if (!appKey || !appSecret || !username || !password) {
      throw new ServiceUnavailableException(
        'bKash is not configured. Set BKASH_APP_KEY, BKASH_APP_SECRET, BKASH_USERNAME, BKASH_PASSWORD.',
      );
    }
    return { appKey, appSecret, username, password };
  }

  private async getToken(): Promise<string> {
    if (this.tokenCache && Date.now() < this.tokenCache.expiresAt - 60_000) {
      return this.tokenCache.id_token;
    }

    const { appKey, appSecret, username, password } = this.credentials();

    const res = await fetch(`${this.baseUrl}/checkout/token/grant`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        username,
        password,
      },
      body: JSON.stringify({ app_key: appKey, app_secret: appSecret }),
    });

    const data: any = await res.json();
    if (!res.ok || data.statusCode !== '0000') {
      throw new ServiceUnavailableException(
        `bKash token grant failed: ${data.statusMessage ?? 'unknown'}`,
      );
    }

    this.tokenCache = {
      ...data,
      expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
    };
    return data.id_token as string;
  }

  private authHeaders(token: string) {
    return {
      'Content-Type': 'application/json',
      Authorization: token,
      'X-APP-Key': this.credentials().appKey,
    };
  }

  async initCheckout(input: InitCheckoutInput): Promise<{ checkoutUrl: string; providerRef: string }> {
    const token = await this.getToken();

    const payload = {
      mode: '0011',
      payerReference: input.customerPhone ?? input.userId,
      callbackURL: input.successUrl,
      amount: (input.amount / 100).toFixed(2),
      currency: input.currency || 'BDT',
      intent: 'sale',
      merchantInvoiceNumber: input.orderId,
    };

    const res = await fetch(`${this.baseUrl}/checkout/create`, {
      method: 'POST',
      headers: this.authHeaders(token),
      body: JSON.stringify(payload),
    });

    const data: any = await res.json();
    if (!res.ok || data.statusCode !== '0000') {
      throw new ServiceUnavailableException(
        `bKash payment create failed: ${data.statusMessage ?? data.errorMessage ?? 'unknown'}`,
      );
    }

    return { checkoutUrl: data.bkashURL, providerRef: data.paymentID };
  }

  async verifyTransaction(providerRef: string): Promise<PaymentEvent> {
    const token = await this.getToken();
    const res = await fetch(`${this.baseUrl}/checkout/payment/status`, {
      method: 'POST',
      headers: this.authHeaders(token),
      body: JSON.stringify({ paymentID: providerRef }),
    });

    const data: any = await res.json();
    if (!res.ok) {
      throw new ServiceUnavailableException(`bKash status query failed: ${data.statusMessage ?? 'unknown'}`);
    }

    return this.mapToEvent(data);
  }

  async verifyCallback(req: Request): Promise<PaymentEvent> {
    const { paymentID, status } = req.query as Record<string, string>;
    if (!paymentID) {
      throw new ServiceUnavailableException('Missing paymentID in bKash callback');
    }

    if (status === 'cancel' || status === 'failure') {
      return {
        status: 'failed',
        providerRef: paymentID,
        amount: 0,
        currency: 'BDT',
        method: 'bKash',
        raw: { ...req.query, reason: status },
      };
    }

    const token = await this.getToken();

    const res = await fetch(`${this.baseUrl}/checkout/execute`, {
      method: 'POST',
      headers: this.authHeaders(token),
      body: JSON.stringify({ paymentID }),
    });

    const data: any = await res.json();

    if (!res.ok || data.statusCode !== '0000') {
      this.logger.warn(`bKash execute non-OK for ${paymentID}: ${data.statusMessage ?? data.errorMessage}`);
      return {
        status: 'failed',
        providerRef: paymentID,
        amount: Math.round(parseFloat(data.amount ?? '0') * 100),
        currency: data.currency ?? 'BDT',
        method: 'bKash',
        raw: data,
      };
    }

    return this.mapToEvent(data);
  }

  async refund(input: RefundInput): Promise<{ refundRef: string; status: 'pending' | 'done' }> {
    const token = await this.getToken();

    const status = await this.verifyTransaction(input.providerRef);
    const trxID = (status.raw as any)?.trxID;
    if (!trxID) {
      throw new ServiceUnavailableException(
        'bKash refund failed: trxID not available; payment may not have been completed',
      );
    }

    const res = await fetch(`${this.baseUrl}/checkout/payment/refund`, {
      method: 'POST',
      headers: this.authHeaders(token),
      body: JSON.stringify({
        paymentID: input.providerRef,
        amount: (input.amount / 100).toFixed(2),
        trxID,
        sku: 'refund',
        reason: input.reason ?? 'Customer refund',
      }),
    });

    const data: any = await res.json();
    if (!res.ok || data.statusCode !== '0000') {
      throw new ServiceUnavailableException(
        `bKash refund failed: ${data.statusMessage ?? data.errorMessage ?? 'unknown'}`,
      );
    }

    return {
      refundRef: data.refundTrxID ?? trxID,
      status: data.transactionStatus === 'Completed' ? 'done' : 'pending',
    };
  }

  private mapToEvent(data: any): PaymentEvent {
    const statusMap: Record<string, PaymentEvent['status']> = {
      Completed: 'succeeded',
      Initiated: 'pending',
      Authorized: 'pending',
    };
    return {
      status: statusMap[data?.transactionStatus] ?? (data?.statusCode === '0000' ? 'succeeded' : 'failed'),
      providerRef: data?.paymentID,
      amount: Math.round(parseFloat(data?.amount ?? '0') * 100),
      currency: data?.currency ?? 'BDT',
      method: 'bKash',
      customerPhone: data?.customerMsisdn,
      raw: data,
    };
  }
}
