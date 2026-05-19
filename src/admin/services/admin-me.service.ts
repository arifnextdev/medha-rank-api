import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import * as bcrypt from 'bcrypt';

@Injectable()
export class AdminMeService {
  constructor(private readonly prisma: PrismaService) {}

  async getMe(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true, email: true, name: true, avatar: true, phone: true,
        status: true, isEmailVerified: true, isTwoFactorEnabled: true,
        lastLoginAt: true, createdAt: true,
        roles: { select: { role: { select: { name: true, rolePermissions: { select: { permissions: { select: { name: true } } } } } } } },
      },
    });
    if (!user) throw new NotFoundException('User not found');

    const permissions = [...new Set(
      user.roles.flatMap((ur) => ur.role.rolePermissions.map((rp) => rp.permissions.name))
    )];
    const role = user.roles[0]?.role.name ?? 'USER';

    return { ...user, roles: undefined, role, permissions };
  }

  async updateMe(userId: string, dto: { name?: string; phone?: string; avatar?: string }) {
    return this.prisma.user.update({
      where: { id: userId },
      data: dto,
      select: { id: true, email: true, name: true, avatar: true, phone: true },
    });
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user?.password) throw new BadRequestException('No password set');
    const valid = await bcrypt.compare(currentPassword, user.password);
    if (!valid) throw new BadRequestException('Current password is incorrect');
    const hash = await bcrypt.hash(newPassword, 12);
    await this.prisma.user.update({ where: { id: userId }, data: { password: hash } });
    return { message: 'Password changed successfully' };
  }

  async getSessions(userId: string) {
    const db = this.prisma as any;
    return db.session.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { lastUsedAt: 'desc' },
      select: { id: true, device: true, platform: true, ip: true, lastUsedAt: true, createdAt: true },
    });
  }

  async revokeSession(userId: string, sessionId: string) {
    const db = this.prisma as any;
    const session = await db.session.findFirst({ where: { id: sessionId, userId } });
    if (!session) throw new NotFoundException('Session not found');
    await db.session.update({ where: { id: sessionId }, data: { revokedAt: new Date() } });
    return { message: 'Session revoked' };
  }

  async revokeAllSessions(userId: string) {
    const db = this.prisma as any;
    await db.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
    return { message: 'All sessions revoked' };
  }
}
