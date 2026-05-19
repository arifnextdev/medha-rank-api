import {
  Controller,
  Get,
  Post,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { CurrentUser, CurrentUserPayload } from '../../common/decorators/current-user.decorator';
import { PaymentsService } from '../payments.service';
import { SubscriptionService } from '../subscription.service';
import { PaymentProviderCode } from '../../infra/payments/payment-provider.interface';

@ApiTags('Payments')
@ApiBearerAuth('JWT-auth')
@Controller('payments')
@UseGuards(JwtAuthGuard)
export class PaymentController {
  constructor(
    private readonly paymentsService: PaymentsService,
    private readonly subscriptionService: SubscriptionService,
  ) {}

  // ==================== Plans ====================

  @Get('plans')
  @ApiOperation({ summary: 'Get all public subscription plans' })
  getPlans() {
    return this.subscriptionService.getPlans(false);
  }

  @Get('plans/:idOrCode')
  @ApiOperation({ summary: 'Get plan detail' })
  getPlan(@Param('idOrCode') idOrCode: string) {
    return this.subscriptionService.getPlan(idOrCode);
  }

  // ==================== Subscriptions ====================

  @Get('subscription')
  @ApiOperation({ summary: 'Get current user active subscription' })
  getSubscription(@CurrentUser() user: CurrentUserPayload) {
    return this.subscriptionService.getActiveSubscription(user.userId);
  }

  @Get('subscription/history')
  @ApiOperation({ summary: 'Get all user subscriptions' })
  getSubscriptionHistory(@CurrentUser() user: CurrentUserPayload) {
    return this.subscriptionService.getUserSubscriptions(user.userId);
  }

  @Post('subscribe')
  @ApiOperation({ summary: 'Subscribe to a plan and initiate payment' })
  async subscribe(
    @CurrentUser() user: CurrentUserPayload,
    @Body() body: { planId: string; provider: PaymentProviderCode; phone?: string; name?: string; email?: string },
  ) {
    const subscription = await this.subscriptionService.createSubscription(user.userId, body.planId);
    const plan = await this.subscriptionService.getPlan(body.planId);

    const paymentResult = await this.paymentsService.initiatePayment({
      userId: user.userId,
      subscriptionId: subscription.id,
      provider: body.provider,
      amount: plan.amount,
      currency: plan.currency,
      customerPhone: body.phone,
      customerName: body.name,
      customerEmail: body.email,
      description: `${plan.name} subscription`,
    });

    return { subscription, payment: paymentResult };
  }

  @Delete('subscription/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Cancel subscription at period end' })
  @ApiQuery({ name: 'immediately', required: false, type: Boolean })
  cancelSubscription(
    @CurrentUser() user: CurrentUserPayload,
    @Query('immediately') immediately?: string,
  ) {
    return this.subscriptionService.cancelSubscription(user.userId, immediately === 'true');
  }

  // ==================== Payments ====================

  @Get('history')
  @ApiOperation({ summary: 'Get payment history' })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'pageSize', required: false, type: Number })
  getHistory(
    @CurrentUser() user: CurrentUserPayload,
    @Query('page') page?: number,
    @Query('pageSize') pageSize?: number,
  ) {
    return this.paymentsService.getPaymentHistory(user.userId, Number(page) || 1, Number(pageSize) || 20);
  }

  @Post(':id/verify')
  @ApiOperation({ summary: 'Verify a payment status with the provider' })
  verifyPayment(@Param('id') id: string, @CurrentUser() user: CurrentUserPayload) {
    return this.paymentsService.verifyPayment(id, user.userId);
  }
}
