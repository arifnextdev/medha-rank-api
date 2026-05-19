import { Injectable, NotFoundException } from '@nestjs/common';
import { PaymentProvider, PaymentProviderCode } from './payment-provider.interface';

@Injectable()
export class PaymentProviderRegistry {
  private readonly providers = new Map<PaymentProviderCode, PaymentProvider>();

  register(provider: PaymentProvider): void {
    this.providers.set(provider.code, provider);
  }

  get(code: PaymentProviderCode): PaymentProvider {
    const provider = this.providers.get(code);
    if (!provider) throw new NotFoundException(`Payment provider '${code}' not registered`);
    return provider;
  }

  list(): PaymentProviderCode[] {
    return Array.from(this.providers.keys());
  }
}
