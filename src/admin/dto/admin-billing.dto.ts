import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsString, IsNumber, IsOptional, IsEnum, IsBoolean, IsObject } from 'class-validator';

export class CreatePlanDto {
  @ApiProperty({ example: 'pro_monthly' })
  @IsString()
  code!: string;

  @ApiProperty({ example: 'Pro Monthly Plan' })
  @IsString()
  name!: string;

  @ApiPropertyOptional({ example: 'Our most popular plan' })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiProperty({ example: 29.99 })
  @IsNumber()
  amount!: number;

  @ApiPropertyOptional({ example: 'USD' })
  @IsOptional()
  @IsString()
  currency?: string;

  @ApiProperty({ enum: ['MONTH', 'YEAR', 'ONE_TIME'], example: 'MONTH' })
  @IsEnum(['MONTH', 'YEAR', 'ONE_TIME'])
  interval!: 'MONTH' | 'YEAR' | 'ONE_TIME';

  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @IsNumber()
  intervalCount?: number;

  @ApiProperty({ example: { storage: '10GB', support: 'priority' } })
  @IsObject()
  features!: Record<string, unknown>;

  @ApiPropertyOptional({ example: 14 })
  @IsOptional()
  @IsNumber()
  trialDays?: number;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  isPublic?: boolean;

  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @IsNumber()
  sortOrder?: number;
}

export class UpdatePlanDto {
  @ApiPropertyOptional({ example: 'Pro Monthly Plan Updated' })
  @IsOptional()
  @IsString()
  name?: string;

  @ApiPropertyOptional({ example: 'Updated description' })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ example: 34.99 })
  @IsOptional()
  @IsNumber()
  amount?: number;

  @ApiPropertyOptional({ example: { storage: '20GB' } })
  @IsOptional()
  @IsObject()
  features?: Record<string, unknown>;

  @ApiPropertyOptional({ example: 7 })
  @IsOptional()
  @IsNumber()
  trialDays?: number;

  @ApiPropertyOptional({ example: false })
  @IsOptional()
  @IsBoolean()
  isPublic?: boolean;

  @ApiPropertyOptional({ example: 2 })
  @IsOptional()
  @IsNumber()
  sortOrder?: number;
}

export class RefundPaymentDto {
  @ApiProperty({ example: 10.00 })
  @IsNumber()
  amount!: number;

  @ApiProperty({ example: 'User requested refund' })
  @IsString()
  reason!: string;
}
