import { Module, OnModuleInit } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PaymentProviderRegistry } from './payment-provider.registry';
import { BkashProvider } from './providers/bkash.provider';
import { SslcommerzProvider } from './providers/sslcommerz.provider';
import { NagadProvider } from './providers/nagad.provider';
import { ManualProvider } from './providers/manual.provider';

@Module({
  imports: [ConfigModule],
  providers: [
    PaymentProviderRegistry,
    BkashProvider,
    SslcommerzProvider,
    NagadProvider,
    ManualProvider,
  ],
  exports: [PaymentProviderRegistry],
})
export class InfraPaymentsModule implements OnModuleInit {
  constructor(
    private readonly registry: PaymentProviderRegistry,
    private readonly bkash: BkashProvider,
    private readonly ssl: SslcommerzProvider,
    private readonly nagad: NagadProvider,
    private readonly manual: ManualProvider,
  ) {}

  onModuleInit() {
    this.registry.register(this.bkash);
    this.registry.register(this.ssl);
    this.registry.register(this.nagad);
    this.registry.register(this.manual);
  }
}
