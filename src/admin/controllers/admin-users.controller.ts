import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  HttpStatus,
  HttpCode,
  Res,
} from '@nestjs/common';
import { Response } from 'express';
import { ConfigService } from '@nestjs/config';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiParam,
  ApiQuery,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser, CurrentUserPayload } from '../../common/decorators/current-user.decorator';
import { AdminUsersService } from '../services/admin-users.service';
import {
  CreateAdminUserDto,
  UpdateAdminUserDto,
  AdminUserQueryDto,
  SuspendUserDto,
  CreateUserNoteDto,
  UpdateUserNoteDto,
  UserTagsDto,
  UserTagDto,
} from '../dto/admin-user.dto';

@ApiTags('Admin - Users')
@ApiBearerAuth('JWT-auth')
@Controller('admin/users')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'SUPER_ADMIN')
export class AdminUsersController {
  constructor(
    private readonly adminUsersService: AdminUsersService,
    private readonly configService: ConfigService,
  ) {}

  @Get('stats')
  @ApiOperation({ summary: 'Get user summary stats' })
  getUserStats() {
    return this.adminUsersService.getUserStats();
  }

  private getCookieConfig(maxAge?: number) {
    const isProduction = this.configService.get('NODE_ENV') === 'production';
    const cookieDomain = this.configService.get<string>('COOKIE_DOMAIN');

    return {
      httpOnly: true,
      secure: isProduction,
      domain: cookieDomain || undefined,
      sameSite: isProduction ? 'none' : 'lax' as any,
      path: '/',
      ...(maxAge && { maxAge }),
    };
  }

  @Get()
  @ApiOperation({ summary: 'Get all users with pagination and filters' })
  @ApiResponse({ status: HttpStatus.OK, description: 'Users retrieved successfully' })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'search', required: false, type: String })
  @ApiQuery({ name: 'status', required: false, enum: ['ACTIVE', 'INACTIVE', 'BLOCKED', 'SUSPENDED', 'PENDING'] })
  @ApiQuery({ name: 'role', required: false, type: String })
  @ApiQuery({ name: 'sortBy', required: false, type: String })
  @ApiQuery({ name: 'sortOrder', required: false, enum: ['asc', 'desc'] })
  getAllUsers(@Query() query: AdminUserQueryDto) {
    return this.adminUsersService.getAllUsers(query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get user by ID' })
  async getUserById(@Param('id') id: string) {
    return this.adminUsersService.getUserById(id);
  }

  @Get(':id/analytics')
  @ApiOperation({ summary: 'Get user analytics' })
  async getUserAnalytics(@Param('id') id: string) {
    return this.adminUsersService.getUserAnalytics(id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a new user' })
  createUser(@Body() createUserDto: CreateAdminUserDto) {
    return this.adminUsersService.createUser(createUserDto);
  }

  @Put(':id')
  @ApiOperation({ summary: 'Update user by ID' })
  @ApiParam({ name: 'id', type: String })
  updateUser(@Param('id') id: string, @Body() updateUserDto: UpdateAdminUserDto) {
    return this.adminUsersService.updateUser(id, updateUserDto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete user by ID (soft delete)' })
  @ApiParam({ name: 'id', type: String })
  deleteUser(@Param('id') id: string) {
    return this.adminUsersService.deleteUser(id);
  }

  @Put(':id/block')
  @ApiOperation({ summary: 'Block user for 30 days' })
  @ApiParam({ name: 'id', type: String })
  blockUser(@Param('id') id: string) {
    return this.adminUsersService.blockUser(id);
  }

  @Put(':id/unblock')
  @ApiOperation({ summary: 'Unblock user' })
  @ApiParam({ name: 'id', type: String })
  unblockUser(@Param('id') id: string) {
    return this.adminUsersService.unblockUser(id);
  }

  @Put(':id/suspend')
  @ApiOperation({ summary: 'Suspend user (reason required)' })
  @ApiParam({ name: 'id', type: String })
  suspendUser(
    @Param('id') id: string,
    @Body() body: SuspendUserDto,
  ) {
    return this.adminUsersService.suspendUser(
      id,
      body.reason,
      body.suspendedUntil ? new Date(body.suspendedUntil) : undefined,
    );
  }

  @Put(':id/verify-email')
  @ApiOperation({ summary: 'Manually verify user email' })
  @ApiParam({ name: 'id', type: String })
  verifyUserEmail(@Param('id') id: string) {
    return this.adminUsersService.verifyUserEmail(id);
  }

  @Get(':id/login-history')
  @ApiOperation({ summary: 'Get user login history (last 50)' })
  @ApiParam({ name: 'id', type: String })
  getUserLoginHistory(@Param('id') id: string) {
    return this.adminUsersService.getUserLoginHistory(id);
  }

  // ==================== User Notes ====================

  @Get(':id/notes')
  @ApiOperation({ summary: 'Get admin notes for a user' })
  @ApiParam({ name: 'id', type: String })
  getUserNotes(@Param('id') id: string) {
    return this.adminUsersService.getUserNotes(id);
  }

  @Post(':id/notes')
  @ApiOperation({ summary: 'Add a note to a user' })
  @ApiParam({ name: 'id', type: String })
  createUserNote(
    @Param('id') userId: string,
    @CurrentUser() admin: CurrentUserPayload,
    @Body() body: CreateUserNoteDto,
  ) {
    return this.adminUsersService.createUserNote(userId, admin.userId, body.body, body.pinned);
  }

  @Patch(':id/notes/:noteId')
  @ApiOperation({ summary: 'Update a user note' })
  @ApiParam({ name: 'id', type: String })
  @ApiParam({ name: 'noteId', type: String })
  updateUserNote(
    @Param('id') userId: string,
    @Param('noteId') noteId: string,
    @CurrentUser() admin: CurrentUserPayload,
    @Body() body: UpdateUserNoteDto,
  ) {
    return this.adminUsersService.updateUserNote(userId, noteId, admin.userId, body);
  }

  @Delete(':id/notes/:noteId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Delete a user note' })
  @ApiParam({ name: 'id', type: String })
  @ApiParam({ name: 'noteId', type: String })
  deleteUserNote(
    @Param('id') userId: string,
    @Param('noteId') noteId: string,
    @CurrentUser() admin: CurrentUserPayload,
  ) {
    const isSuperAdmin = admin.roles?.includes('SUPER_ADMIN') ?? false;
    return this.adminUsersService.deleteUserNote(userId, noteId, admin.userId, isSuperAdmin);
  }

  // ==================== User Tags ====================

  @Get(':id/tags')
  @ApiOperation({ summary: 'Get tags for a user' })
  @ApiParam({ name: 'id', type: String })
  getUserTags(@Param('id') id: string) {
    return this.adminUsersService.getUserTags(id);
  }

  @Put(':id/tags')
  @ApiOperation({ summary: 'Replace all tags on a user' })
  @ApiParam({ name: 'id', type: String })
  setUserTags(@Param('id') id: string, @Body() body: UserTagsDto) {
    return this.adminUsersService.setUserTags(id, body.tags);
  }

  @Post(':id/tags')
  @ApiOperation({ summary: 'Add a single tag to a user' })
  @ApiParam({ name: 'id', type: String })
  addUserTag(@Param('id') id: string, @Body() body: UserTagDto) {
    return this.adminUsersService.addUserTag(id, body.tag);
  }

  @Delete(':id/tags/:tag')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Remove a tag from a user' })
  @ApiParam({ name: 'id', type: String })
  @ApiParam({ name: 'tag', type: String })
  removeUserTag(@Param('id') id: string, @Param('tag') tag: string) {
    return this.adminUsersService.removeUserTag(id, tag);
  }

  // ==================== Impersonation (SUPER_ADMIN only) ====================

  @Post(':id/impersonate')
  @Roles('SUPER_ADMIN')
  @ApiOperation({ summary: 'Start a 15-minute impersonation session for a user (SUPER_ADMIN only)' })
  @ApiParam({ name: 'id', type: String })
  async impersonateUser(
    @Param('id') targetId: string, 
    @CurrentUser() admin: CurrentUserPayload,
    @Res({ passthrough: true }) res: Response
  ) {
    const result = await this.adminUsersService.impersonateUser(targetId, admin.userId);
    
    // Set cookies
    res.cookie(
      'refreshToken',
      result.refreshToken,
      this.getCookieConfig(7 * 24 * 60 * 60 * 1000),
    );
    res.cookie(
      'accessToken',
      result.accessToken,
      this.getCookieConfig(24 * 60 * 60 * 1000),
    );

    return {
      status: true,
      message: `Now impersonating ${result.targetUser.name}`,
      data: result
    };
  }
}
