import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Patch,
  Body,
  Param,
  Query,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser, CurrentUserPayload } from '../../common/decorators/current-user.decorator';
import { AdminBillingService } from '../services/admin-billing.service';
import { CreatePlanDto, UpdatePlanDto, RefundPaymentDto } from '../dto/admin-billing.dto';

@ApiTags('Admin - Billing')
@ApiBearerAuth('JWT-auth')
@Controller('admin/billing')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'SUPER_ADMIN')
export class AdminBillingController {
  constructor(private readonly svc: AdminBillingService) {}

  // ==================== Plans ====================

  @Get('plans')
  @ApiOperation({ summary: 'Get all plans (incl. private)' })
  getPlans() {
    return this.svc.getPlans();
  }

  @Get('plans/:id')
  @ApiOperation({ summary: 'Get plan detail' })
  getPlan(@Param('id') id: string) {
    return this.svc.getPlan(id);
  }

  @Post('plans')
  @ApiOperation({ summary: 'Create a subscription plan' })
  createPlan(
    @Body() body: CreatePlanDto,
  ) {
    return this.svc.createPlan(body);
  }

  @Put('plans/:id')
  @ApiOperation({ summary: 'Update a plan' })
  updatePlan(
    @Param('id') id: string,
    @Body() body: UpdatePlanDto,
  ) {
    return this.svc.updatePlan(id, body);
  }

  @Delete('plans/:id')
  @HttpCode(HttpStatus.OK)
  @Roles('SUPER_ADMIN')
  @ApiOperation({ summary: 'Delete a plan (SUPER_ADMIN, no active subs)' })
  deletePlan(@Param('id') id: string) {
    return this.svc.deletePlan(id);
  }

  // ==================== Subscriptions ====================

  @Get('subscriptions')
  @ApiOperation({ summary: 'List all subscriptions with filters' })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'pageSize', required: false, type: Number })
  @ApiQuery({ name: 'status', required: false, enum: ['TRIALING', 'ACTIVE', 'PAST_DUE', 'CANCELED', 'EXPIRED'] })
  getSubscriptions(
    @Query('page') page?: number,
    @Query('pageSize') pageSize?: number,
    @Query('status') status?: string,
  ) {
    return this.svc.getAllSubscriptions(Number(page) || 1, Number(pageSize) || 20, status);
  }

  @Post('subscriptions/:id/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Cancel a subscription' })
  @ApiQuery({ name: 'immediately', required: false, type: Boolean })
  cancelSubscription(
    @Param('id') id: string,
    @Query('immediately') immediately?: string,
  ) {
    return this.svc.cancelUserSubscription(id, immediately === 'true');
  }

  // ==================== Payments ====================

  @Get('payments')
  @ApiOperation({ summary: 'List all payments with filters' })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'pageSize', required: false, type: Number })
  @ApiQuery({ name: 'status', required: false, enum: ['PENDING', 'SUCCEEDED', 'FAILED', 'REFUNDED'] })
  @ApiQuery({ name: 'provider', required: false, enum: ['SSLCOMMERZ', 'BKASH', 'NAGAD', 'MANUAL'] })
  @ApiQuery({ name: 'userId', required: false, type: String })
  @ApiQuery({ name: 'from', required: false, type: String })
  @ApiQuery({ name: 'to', required: false, type: String })
  getPayments(
    @Query('page') page?: number,
    @Query('pageSize') pageSize?: number,
    @Query('status') status?: string,
    @Query('provider') provider?: string,
    @Query('userId') userId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.svc.getAllPayments(Number(page) || 1, Number(pageSize) || 20, { status, provider, userId, from, to });
  }

  @Get('payments/:id')
  @ApiOperation({ summary: 'Get payment detail with refunds' })
  getPayment(@Param('id') id: string) {
    return this.svc.getPayment(id);
  }

  @Post('payments/:id/refund')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Issue a refund on a succeeded payment' })
  refundPayment(
    @Param('id') id: string,
    @Body() body: RefundPaymentDto,
    @CurrentUser() admin: CurrentUserPayload,
  ) {
    return this.svc.refundPayment(id, body.amount, body.reason, admin.userId);
  }

  @Post('payments/:id/confirm')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Confirm a MANUAL/PENDING payment (bank transfer, cash)' })
  confirmPayment(
    @Param('id') id: string,
    @CurrentUser() admin: CurrentUserPayload,
  ) {
    return this.svc.confirmManualPayment(id, admin.userId);
  }

  // ==================== Revenue Stats ====================

  @Get('revenue')
  @ApiOperation({ summary: 'Get revenue statistics' })
  @ApiQuery({ name: 'range', required: false, enum: ['7d', '30d', '90d', '12m'] })
  getRevenue(@Query('range') range?: '7d' | '30d' | '90d' | '12m') {
    return this.svc.getRevenueStats(range ?? '30d');
  }

  @Post('sync')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Sync/Reconcile all pending payments' })
  syncPayments() {
    return this.svc.syncPendingPayments();
  }
}
