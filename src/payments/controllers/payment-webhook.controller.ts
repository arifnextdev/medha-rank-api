import {
  Controller,
  Post,
  Get,
  Param,
  Req,
  Res,
  HttpCode,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiExcludeEndpoint } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { PaymentsService } from '../payments.service';
import { PaymentProviderCode } from '../../infra/payments/payment-provider.interface';
import { ConfigService } from '@nestjs/config';

const VALID_PROVIDERS: PaymentProviderCode[] = ['bkash', 'sslcommerz', 'nagad', 'manual'];

@ApiTags('Payments - Webhooks')
@Controller('webhooks')
export class PaymentWebhookController {
  private readonly logger = new Logger(PaymentWebhookController.name);

  constructor(
    private readonly paymentsService: PaymentsService,
    private readonly config: ConfigService,
  ) {}

  // ==================== Browser callback (bKash GET, SSLCommerz POST, Nagad GET) ====================

  @Get('payments/callback/:provider')
  @ApiOperation({ summary: 'Payment gateway browser callback (GET) — bKash, Nagad' })
  async callbackGet(
    @Param('provider') provider: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    return this.handleCallback(provider as PaymentProviderCode, req, res);
  }

  @Post('payments/callback/:provider')
  @ApiOperation({ summary: 'Payment gateway browser callback (POST) — SSLCommerz' })
  async callbackPost(
    @Param('provider') provider: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    return this.handleCallback(provider as PaymentProviderCode, req, res);
  }

  // ==================== Server-to-server IPN (no redirect) ====================

  @Post('sslcommerz/ipn')
  @HttpCode(HttpStatus.OK)
  @ApiExcludeEndpoint()
  async sslIpn(@Req() req: Request) {
    try {
      await this.paymentsService.handleCallback('sslcommerz', req);
    } catch (err) {
      this.logger.error(`SSLCommerz IPN error: ${(err as Error).message}`);
    }
    return { received: true };
  }

  @Post('bkash/ipn')
  @HttpCode(HttpStatus.OK)
  @ApiExcludeEndpoint()
  async bkashIpn(@Req() req: Request) {
    try {
      await this.paymentsService.handleCallback('bkash', req);
    } catch (err) {
      this.logger.error(`bKash IPN error: ${(err as Error).message}`);
    }
    return { received: true };
  }

  // ==================== Shared handler ====================

  private async handleCallback(provider: PaymentProviderCode, req: Request, res: Response) {
    const appUrl = this.config.get('APP_URL', 'http://localhost:8000');
    const frontendUrl = this.config.get('FRONTEND_URL', appUrl);

    if (!VALID_PROVIDERS.includes(provider)) {
      res.redirect(`${frontendUrl}/payment/failed?reason=unknown_provider`);
      return;
    }

    const result =
      ((req.method === 'POST' ? req.body : req.query) as Record<string, string>)?.result;
    if (result === 'cancelled') {
      res.redirect(`${frontendUrl}/payment/cancelled`);
      return;
    }

    try {
      const handlerResult = await this.paymentsService.handleCallback(provider, req);
      const status = handlerResult.status;

      if (status === 'SUCCEEDED') {
        res.redirect(`${frontendUrl}/payment/success?paymentId=${handlerResult.paymentId}`);
      } else if (status === 'FAILED') {
        res.redirect(`${frontendUrl}/payment/failed?paymentId=${handlerResult.paymentId}`);
      } else {
        res.redirect(`${frontendUrl}/payment/pending?paymentId=${handlerResult.paymentId ?? ''}`);
      }
    } catch (err) {
      this.logger.error(`Callback error for ${provider}: ${(err as Error).message}`);
      res.redirect(`${frontendUrl}/payment/failed?reason=server_error`);
    }
  }
}
