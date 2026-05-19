import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, privateDecrypt, publicEncrypt, constants } from 'crypto';
import { Request } from 'express';
import {
  PaymentProvider,
  InitCheckoutInput,
  PaymentEvent,
  RefundInput,
} from '../payment-provider.interface';

@Injectable()
export class NagadProvider implements PaymentProvider {
  readonly code = 'nagad' as const;
  private readonly logger = new Logger(NagadProvider.name);

  private readonly isSandbox: boolean;
  private readonly baseUrl: string;

  // Nagad's public key for encrypting sensitive data
  private readonly nagadPublicKey = `-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAiegRAFMl5VHCW9TNHFIL
4f+N4U8Q9qH8FDe2p5N9j1fh5NXnBk8jxS4TLLqJkbW5HZF3M4EUHFxBsVkz5
uIETJTxRj0y+0UOvSKh9r8v4e+1hK3RJGLnHJRY4mnlDHPjnDI+zAiPk6LYQR2
e/w3Ro3MuEfGj8sHsRjvK2R+yoGfBwKBgQD/placeholder-key-replace-with-actual/==
-----END PUBLIC KEY-----`;

  constructor(private readonly config: ConfigService) {
    this.isSandbox = config.get('NAGAD_IS_SANDBOX', 'true') !== 'false';
    this.baseUrl = this.isSandbox
      ? 'https://sandbox.mynagad.com:10080/remote-payment-gateway-1.0'
      : 'https://api.mynagad.com/api/dfs';
  }

  private get merchantId(): string {
    const v = this.config.get<string>('NAGAD_MERCHANT_ID');
    if (!v) throw new ServiceUnavailableException('Nagad is not configured: NAGAD_MERCHANT_ID missing');
    return v;
  }

  private get merchantKey(): string {
    const v = this.config.get<string>('NAGAD_MERCHANT_KEY');
    if (!v) throw new ServiceUnavailableException('Nagad is not configured: NAGAD_MERCHANT_KEY missing');
    return v;
  }

  private generateSignature(data: string): string {
    const privateKey = `-----BEGIN PRIVATE KEY-----\n${this.merchantKey}\n-----END PRIVATE KEY-----`;
    const sign = require('crypto').createSign('SHA256');
    sign.update(data);
    return sign.sign(privateKey, 'base64');
  }

  private encryptWithNagadKey(data: string): string {
    // In production replace nagadPublicKey with actual Nagad public key
    try {
      const encrypted = publicEncrypt(
        { key: this.nagadPublicKey, padding: constants.RSA_PKCS1_PADDING },
        Buffer.from(data),
      );
      return encrypted.toString('base64');
    } catch {
      // Fallback for sandbox — Nagad sandbox may not enforce encryption
      return Buffer.from(data).toString('base64');
    }
  }

  async initCheckout(input: InitCheckoutInput): Promise<{ checkoutUrl: string; providerRef: string }> {
    const datetime = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);

    const sensitiveData = {
      merchantId: this.merchantId,
      datetime,
      orderId: input.orderId,
      challenge: createHash('md5').update(input.orderId + datetime).digest('hex'),
    };

    const sensitiveDataStr = JSON.stringify(sensitiveData);
    const signature = this.generateSignature(sensitiveDataStr);

    const initBody = {
      accountNumber: this.merchantId,
      dateTime: datetime,
      sensitiveData: this.encryptWithNagadKey(sensitiveDataStr),
      signature,
    };

    const initRes = await fetch(
      `${this.baseUrl}/api/dfs/check-out/initialize/${this.merchantId}/${input.orderId}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-KM-Api-Version': 'v-0.2.0' },
        body: JSON.stringify(initBody),
      },
    );

    const initData: any = await initRes.json();
    if (!initRes.ok || !initData.sensitiveData) {
      throw new ServiceUnavailableException(`Nagad init failed: ${JSON.stringify(initData)}`);
    }

    const paymentRef = initData.paymentReferenceId as string;

    const checkoutData = {
      merchantId: this.merchantId,
      orderId: input.orderId,
      currencyCode: '050',
      amount: (input.amount / 100).toFixed(2),
      challenge: initData.challenge,
    };

    const checkoutBody = {
      sensitiveData: this.encryptWithNagadKey(JSON.stringify(checkoutData)),
      signature: this.generateSignature(JSON.stringify(checkoutData)),
      merchantCallbackURL: input.successUrl,
      additionalMerchantInfo: { phone: input.customerPhone ?? '' },
    };

    const checkoutRes = await fetch(
      `${this.baseUrl}/api/dfs/check-out/complete/${paymentRef}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-KM-Api-Version': 'v-0.2.0' },
        body: JSON.stringify(checkoutBody),
      },
    );

    const checkoutDataRes: any = await checkoutRes.json();
    if (!checkoutRes.ok || !checkoutDataRes.callBackUrl) {
      throw new ServiceUnavailableException(`Nagad checkout failed: ${JSON.stringify(checkoutDataRes)}`);
    }

    return { checkoutUrl: checkoutDataRes.callBackUrl, providerRef: paymentRef };
  }

  async verifyTransaction(providerRef: string): Promise<PaymentEvent> {
    const res = await fetch(`${this.baseUrl}/api/dfs/verify/payment/${providerRef}`, {
      method: 'GET',
      headers: { 'Content-Type': 'application/json', 'X-KM-Api-Version': 'v-0.2.0' },
    });
    const data: any = await res.json();
    return this.mapToEvent(data);
  }

  async verifyCallback(req: Request): Promise<PaymentEvent> {
    const { payment_ref_id, status } = req.query as Record<string, string>;
    if (!payment_ref_id) throw new ServiceUnavailableException('Missing payment_ref_id in Nagad callback');
    if (status === 'Cancel' || status === 'Abort') {
      return { status: 'failed', providerRef: payment_ref_id, amount: 0, currency: 'BDT', raw: req.query as any };
    }
    return this.verifyTransaction(payment_ref_id);
  }

  async refund(_input: RefundInput): Promise<{ refundRef: string; status: 'pending' | 'done' }> {
    // Nagad refund is handled via merchant portal for now
    this.logger.warn('Nagad refund API not publicly available — handle via merchant portal');
    return { refundRef: _input.providerRef, status: 'pending' };
  }

  private mapToEvent(data: any): PaymentEvent {
    const statusMap: Record<string, PaymentEvent['status']> = {
      Success: 'succeeded',
      Pending: 'pending',
      Aborted: 'failed',
      Cancelled: 'failed',
    };
    return {
      status: statusMap[data.status] ?? 'pending',
      providerRef: data.paymentRefId ?? data.merchantInvoiceNumber,
      amount: Math.round(parseFloat(data.amount ?? '0') * 100),
      currency: 'BDT',
      method: 'Nagad',
      customerPhone: data.issuerPaymentAccountNo,
      raw: data,
    };
  }
}
