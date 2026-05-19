import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { Prisma, UserStatus } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import {
  CreateAdminUserDto,
  UpdateAdminUserDto,
  AdminUserQueryDto,
} from '../dto/admin-user.dto';
import * as bcrypt from 'bcrypt';

@Injectable()
export class AdminUsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  async getAllUsers(query: AdminUserQueryDto) {
    const {
      page = 1,
      limit = 10,
      search,
      status,
      role,
      sortBy = 'createdAt',
      sortOrder = 'desc',
      plan,
    } = query;

    // Convert string values to numbers
    const pageNum = parseInt(page as any, 10) || 1;
    const limitNum = parseInt(limit as any, 10) || 10;

    const skip = (pageNum - 1) * limitNum;
    const take = limitNum;

    // Build where clause
    const where: Prisma.UserWhereInput = {
      deletedAt: null, // Only get non-deleted users
    };

    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
      ];
    }

    if (status) {
      where.status = status;
    }

    if (role) {
      where.roles = {
        some: {
          role: {
            name: role,
          },
        },
      };
    }

    if (plan) {
      where.subscriptions = {
        some: {
          status: 'ACTIVE',
          plan: {
            code: plan,
          },
        },
      };
    }

    // Get total count
    const total = await this.prisma.user.count({ where });

    // Get users with pagination
    const users = await this.prisma.user.findMany({
      where,
      skip,
      take,
      orderBy: { [sortBy]: sortOrder },
      select: {
        id: true,
        email: true,
        name: true,
        phone: true,
        status: true,
        isEmailVerified: true,
        isTwoFactorEnabled: true,
        isSellerVerified: true,
        lastLoginAt: true,
        createdAt: true,
        updatedAt: true,
        roles: {
          select: {
            role: {
              select: {
                name: true,
                description: true,
              },
            },
          },
        },
        subscriptions: {
          where: { status: 'ACTIVE' },
          select: {
            plan: {
              select: {
                name: true,
                code: true,
              },
            },
          },
        },
      },
    });

    return {
      data: users,
      meta: {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.ceil(total / limitNum),
      },
    };
  }

  async getUserStats() {
    const [total, active, pending, twoFactor] = await Promise.all([
      this.prisma.user.count({ where: { deletedAt: null } }),
      this.prisma.user.count({ where: { status: 'ACTIVE', deletedAt: null } }),
      this.prisma.user.count({ where: { isEmailVerified: false, deletedAt: null } }),
      this.prisma.user.count({ where: { isTwoFactorEnabled: true, deletedAt: null } }),
    ]);

    return {
      total,
      active,
      pending,
      twoFactor,
    };
  }

  async getUserAnalytics(id: string) {
    // Last 30 days of activity (logins)
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const loginStats = await this.prisma.loginHistory.groupBy({
      by: ['createdAt'],
      where: {
        userId: id,
        createdAt: { gte: thirtyDaysAgo },
      },
      _count: { _all: true },
    });

    // Activity intensity (actions per day)
    const activityStats = await this.prisma.auditLog.groupBy({
      by: ['createdAt'],
      where: {
        userId: id,
        createdAt: { gte: thirtyDaysAgo },
      },
      _count: { _all: true },
    });

    // Helper to format data for charts (by day)
    const formatByDay = (data: any[]) => {
      const daily: Record<string, number> = {};
      data.forEach((item) => {
        const day = item.createdAt.toISOString().split('T')[0];
        daily[day] = (daily[day] || 0) + (item._count._all || 1);
      });
      return Object.entries(daily).map(([name, value]) => ({ name, value }));
    };

    return {
      logins: formatByDay(loginStats),
      activities: formatByDay(activityStats),
    };
  }

  async getUserById(id: string) {
    const db = this.prisma as any;
    const user = await db.user.findFirst({
      where: { id, deletedAt: null },
      select: {
        id: true,
        email: true,
        name: true,
        phone: true,
        avatar: true,
        status: true,
        isEmailVerified: true,
        isTwoFactorEnabled: true,
        isSellerVerified: true,
        blockedUntil: true,
        lastLoginAt: true,
        emailVerifiedAt: true,
        tags: true,
        createdAt: true,
        updatedAt: true,
        roles: {
          select: {
            role: {
              select: {
                id: true,
                name: true,
                description: true,
              },
            },
          },
        },
        accounts: {
          select: {
            type: true,
            provider: true,
            createdAt: true,
          },
        },
        subscriptions: {
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            status: true,
            currentPeriodStart: true,
            currentPeriodEnd: true,
            plan: {
              select: {
                name: true,
                code: true,
                amount: true,
                currency: true,
              },
            },
          },
        },
        payments: {
          take: 10,
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            amount: true,
            currency: true,
            status: true,
            provider: true,
            createdAt: true,
          },
        },
        auditLogs: {
          take: 20,
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            action: true,
            entity: true,
            createdAt: true,
            ip: true,
          },
        },
        loginHistory: {
          take: 10,
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            attempt: true,
            ip: true,
            country: true,
            city: true,
            userAgent: true,
            createdAt: true,
          },
        },
      },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    return user;
  }

  async createUser(createUserDto: CreateAdminUserDto) {
    const { email, password, roles = ['USER'], ...userData } = createUserDto;

    // Check if user already exists
    const existingUser = await this.prisma.user.findUnique({
      where: { email },
    });

    if (existingUser) {
      throw new ConflictException('User with this email already exists');
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 12);

    // Create user with roles
    const user = await this.prisma.user.create({
      data: {
        ...userData,
        email,
        password: hashedPassword,
        roles: {
          create: roles.map((roleName) => ({
            role: {
              connectOrCreate: {
                where: { name: roleName },
                create: { name: roleName, description: `${roleName} role` },
              },
            },
          })),
        },
      },
      select: {
        id: true,
        email: true,
        name: true,
        phone: true,
        status: true,
        isEmailVerified: true,
        createdAt: true,
        roles: {
          select: {
            role: {
              select: {
                name: true,
              },
            },
          },
        },
      },
    });

    return user;
  }

  async updateUser(id: string, updateUserDto: UpdateAdminUserDto) {
    const { roles, ...userData } = updateUserDto;

    // Check if user exists
    const existingUser = await this.prisma.user.findFirst({
      where: { id, deletedAt: null },
    });

    if (!existingUser) {
      throw new NotFoundException('User not found');
    }

    // If email is being updated, check for conflicts
    if (userData.email && userData.email !== existingUser.email) {
      const emailExists = await this.prisma.user.findUnique({
        where: { email: userData.email },
      });

      if (emailExists) {
        throw new ConflictException('User with this email already exists');
      }
    }

    // Update user
    const updatedUser = await this.prisma.user.update({
      where: { id },
      data: {
        ...userData,
        ...(roles && {
          roles: {
            deleteMany: {},
            create: roles.map((roleName) => ({
              role: {
                connectOrCreate: {
                  where: { name: roleName },
                  create: { name: roleName, description: `${roleName} role` },
                },
              },
            })),
          },
        }),
      },
      select: {
        id: true,
        email: true,
        name: true,
        phone: true,
        status: true,
        isEmailVerified: true,
        isTwoFactorEnabled: true,
        updatedAt: true,
        roles: {
          select: {
            role: {
              select: {
                name: true,
              },
            },
          },
        },
      },
    });

    return updatedUser;
  }

  async deleteUser(id: string) {
    const user = await this.prisma.user.findFirst({
      where: { id, deletedAt: null },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    // Soft delete
    await this.prisma.user.update({
      where: { id },
      data: {
        deletedAt: new Date(),
        email: `${user.email}_deleted_${Date.now()}`, // Prevent email conflicts
      },
    });

    return { message: 'User deleted successfully' };
  }

  async blockUser(id: string) {
    const user = await this.prisma.user.findFirst({
      where: { id, deletedAt: null },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    const updatedUser = await this.prisma.user.update({
      where: { id },
      data: {
        status: UserStatus.BLOCKED,
        blockedUntil: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), // 30 days
      },
      select: {
        id: true,
        email: true,
        name: true,
        status: true,
        blockedUntil: true,
      },
    });

    return updatedUser;
  }

  async unblockUser(id: string) {
    const user = await this.prisma.user.findFirst({
      where: { id, deletedAt: null },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    const updatedUser = await this.prisma.user.update({
      where: { id },
      data: {
        status: UserStatus.ACTIVE,
        blockedUntil: null,
      },
      select: {
        id: true,
        email: true,
        name: true,
        status: true,
        blockedUntil: true,
      },
    });

    return updatedUser;
  }

  async verifyUserEmail(id: string) {
    const user = await this.prisma.user.findFirst({
      where: { id, deletedAt: null },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    const updatedUser = await this.prisma.user.update({
      where: { id },
      data: {
        isEmailVerified: true,
        emailVerifiedAt: new Date(),
      },
      select: {
        id: true,
        email: true,
        name: true,
        isEmailVerified: true,
        emailVerifiedAt: true,
      },
    });

    return updatedUser;
  }

  async getUserLoginHistory(id: string) {
    const user = await this.prisma.user.findFirst({
      where: { id, deletedAt: null },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    const loginHistory = await this.prisma.loginHistory.findMany({
      where: { userId: id },
      orderBy: { createdAt: 'desc' },
      take: 50, // Last 50 login attempts
      select: {
        id: true,
        attempt: true,
        ip: true,
        userAgent: true,
        country: true,
        city: true,
        createdAt: true,
      },
    });

    return {
      userId: id,
      loginHistory,
    };
  }

  async suspendUser(id: string, reason: string, suspendedUntil?: Date) {
    const db = this.prisma as any;
    const user = await db.user.findFirst({ where: { id, deletedAt: null } });
    if (!user) throw new NotFoundException('User not found');

    return db.user.update({
      where: { id },
      data: {
        status: 'SUSPENDED',
        blockedUntil: suspendedUntil ?? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
      select: { id: true, email: true, name: true, status: true, blockedUntil: true },
    });
  }

  // ==================== User Notes ====================

  private async ensureUser(id: string) {
    const user = await this.prisma.user.findFirst({ where: { id, deletedAt: null } });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  async getUserNotes(userId: string) {
    await this.ensureUser(userId);
    const db = this.prisma as any;
    return db.userNote.findMany({
      where: { userId },
      orderBy: [{ pinned: 'desc' }, { createdAt: 'desc' }],
      include: { admin: { select: { id: true, name: true, email: true } } },
    });
  }

  async createUserNote(userId: string, adminId: string, body: string, pinned = false) {
    await this.ensureUser(userId);
    const db = this.prisma as any;
    return db.userNote.create({
      data: { userId, adminId, body, pinned },
      include: { admin: { select: { id: true, name: true, email: true } } },
    });
  }

  async updateUserNote(userId: string, noteId: string, adminId: string, dto: { body?: string; pinned?: boolean }) {
    const db = this.prisma as any;
    const note = await db.userNote.findFirst({ where: { id: noteId, userId } });
    if (!note) throw new NotFoundException('Note not found');
    if (note.adminId !== adminId) throw new ForbiddenException('Cannot edit another admin\'s note');
    return db.userNote.update({ where: { id: noteId }, data: dto });
  }

  async deleteUserNote(userId: string, noteId: string, adminId: string, isSuperAdmin: boolean) {
    const db = this.prisma as any;
    const note = await db.userNote.findFirst({ where: { id: noteId, userId } });
    if (!note) throw new NotFoundException('Note not found');
    if (!isSuperAdmin && note.adminId !== adminId) throw new ForbiddenException('Cannot delete another admin\'s note');
    await db.userNote.delete({ where: { id: noteId } });
    return { message: 'Note deleted' };
  }

  // ==================== User Tags ====================

  async getUserTags(userId: string): Promise<string[]> {
    await this.ensureUser(userId);
    const db = this.prisma as any;
    const user = await db.user.findUnique({ where: { id: userId }, select: { tags: true } });
    return user?.tags ?? [];
  }

  async setUserTags(userId: string, tags: string[]) {
    await this.ensureUser(userId);
    const db = this.prisma as any;
    const normalized = [...new Set(tags.map((t: string) => t.toLowerCase().trim()).filter(Boolean))];
    return db.user.update({
      where: { id: userId },
      data: { tags: normalized },
      select: { id: true, tags: true },
    });
  }

  async addUserTag(userId: string, tag: string) {
    await this.ensureUser(userId);
    const db = this.prisma as any;
    const user = await db.user.findUnique({ where: { id: userId }, select: { tags: true } });
    const current: string[] = user?.tags ?? [];
    const normalized = tag.toLowerCase().trim();
    if (current.includes(normalized)) return { id: userId, tags: current };
    return db.user.update({
      where: { id: userId },
      data: { tags: [...current, normalized] },
      select: { id: true, tags: true },
    });
  }

  async removeUserTag(userId: string, tag: string) {
    await this.ensureUser(userId);
    const db = this.prisma as any;
    const user = await db.user.findUnique({ where: { id: userId }, select: { tags: true } });
    const normalized = tag.toLowerCase().trim();
    return db.user.update({
      where: { id: userId },
      data: { tags: (user?.tags ?? []).filter((t: string) => t !== normalized) },
      select: { id: true, tags: true },
    });
  }

  // ==================== Impersonation ====================

  async impersonateUser(targetUserId: string, actorAdminId: string) {
    const target = await this.prisma.user.findFirst({
      where: { id: targetUserId, deletedAt: null },
      select: { id: true, email: true, name: true, status: true },
    });
    if (!target) throw new NotFoundException('Target user not found');
    if (target.status === UserStatus.BLOCKED || (target.status as string) === 'SUSPENDED') {
      throw new BadRequestException('Cannot impersonate a blocked or suspended user');
    }

    const payload = { 
      userId: target.id, 
      status: target.status, 
      impersonatedBy: actorAdminId 
    };

    const accessToken = await this.jwt.signAsync(payload, { expiresIn: '1d' });
    const refreshToken = await this.jwt.signAsync(payload, { expiresIn: '7d' });

    // Store refresh token in account if exists
    await this.prisma.account.updateMany({
      where: { userId: target.id },
      data: { refreshToken: refreshToken },
    });

    return { 
      accessToken, 
      refreshToken, 
      targetUser: { id: target.id, email: target.email, name: target.name } 
    };
  }
}
