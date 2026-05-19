import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsString, IsArray, IsOptional, IsBoolean, IsObject } from 'class-validator';

export class CreateNotificationTemplateDto {
  @ApiProperty({ example: 'WELCOME_EMAIL' })
  @IsString()
  code!: string;

  @ApiProperty({ example: 'EMAIL' })
  @IsString()
  channel!: string;

  @ApiPropertyOptional({ example: 'en' })
  @IsOptional()
  @IsString()
  locale?: string;

  @ApiPropertyOptional({ example: 'Welcome to our platform' })
  @IsOptional()
  @IsString()
  subject?: string;

  @ApiProperty({ example: '<h1>Hello {{name}}!</h1>' })
  @IsString()
  body!: string;

  @ApiPropertyOptional({ example: ['name'] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  variables?: string[];
}

export class UpdateNotificationTemplateDto {
  @ApiPropertyOptional({ example: 'Updated subject' })
  @IsOptional()
  @IsString()
  subject?: string;

  @ApiPropertyOptional({ example: 'Updated body' })
  @IsOptional()
  @IsString()
  body?: string;

  @ApiPropertyOptional({ example: ['name', 'date'] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  variables?: string[];

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateBroadcastDto {
  @ApiProperty({ example: 'System Maintenance' })
  @IsString()
  title!: string;

  @ApiProperty({ example: 'We will be down for 2 hours' })
  @IsString()
  body!: string;

  @ApiProperty({ example: ['EMAIL', 'PUSH'] })
  @IsArray()
  @IsString({ each: true })
  channels!: string[];

  @ApiPropertyOptional({ example: 'ALL_USERS' })
  @IsOptional()
  @IsString()
  audienceType?: string;

  @ApiPropertyOptional({ example: { country: 'US' } })
  @IsOptional()
  @IsObject()
  audienceFilters?: object;

  @ApiPropertyOptional({ example: ['user-id-1'] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  audienceUserIds?: string[];

  @ApiPropertyOptional({ example: '2026-12-31T23:59:59Z' })
  @IsOptional()
  @IsString()
  scheduleAt?: string;

  @ApiPropertyOptional({ example: '/dashboard' })
  @IsOptional()
  @IsString()
  deeplink?: string;

  @ApiPropertyOptional({ example: 'template-id-1' })
  @IsOptional()
  @IsString()
  templateId?: string;
}

export class EstimateAudienceDto {
  @ApiProperty({ example: { country: 'US' } })
  @IsObject()
  filters!: object;
}
