import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { AdminSearchService } from '../services/admin-search.service';

@ApiTags('Admin - Search')
@ApiBearerAuth('JWT-auth')
@Controller('admin/search')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'SUPER_ADMIN', 'MODERATOR', 'SUPPORT', 'EDITOR')
export class AdminSearchController {
  constructor(private readonly adminSearchService: AdminSearchService) {}

  @Get()
  @ApiOperation({ summary: 'Global admin search across users, blogs, and roles' })
  @ApiQuery({ name: 'q', description: 'Search query (min 2 chars)', type: String })
  @ApiQuery({ name: 'limit', description: 'Results per type (max 20)', required: false, type: Number })
  search(
    @Query('q') query: string,
    @Query('limit') limit?: number,
  ) {
    return this.adminSearchService.search(query, limit ? Number(limit) : 5);
  }
}
