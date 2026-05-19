import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsString, IsArray, IsOptional } from 'class-validator';

export class CreateRoleDto {
  @ApiProperty({ example: 'MODERATOR' })
  @IsString()
  name!: string;

  @ApiPropertyOptional({ example: 'Moderator role for managing content' })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ example: ['blog.read', 'blog.update'] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  permissions?: string[];
}

export class UpdateRoleDto {
  @ApiPropertyOptional({ example: 'MODERATOR_UPDATED' })
  @IsOptional()
  @IsString()
  name?: string;

  @ApiPropertyOptional({ example: 'Updated description' })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ example: ['blog.read', 'blog.update', 'blog.delete'] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  permissions?: string[];
}
