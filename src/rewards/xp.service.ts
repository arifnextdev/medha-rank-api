import { Injectable } from '@nestjs/common';
import { PrismaService } from 'src/prisma/prisma.service';
import { RedisService } from 'src/common/redis/redis.service';

@Injectable()
export class XpService {
  constructor(
    private prisma: PrismaService,
    private redis: RedisService,
  ) {}

  async addXp(userId: string, amount: number) {
    if (amount <= 0) return;

    await this.prisma.userProfile.upsert({
      where: { userId },
      update: { xp: { increment: amount } },
      create: { userId, xp: amount },
    });

    const today = this.todayStr();
    const yearStart = new Date(new Date().getFullYear(), 0, 1);
    const d = new Date();
    const week = Math.ceil(
      ((d.getTime() - yearStart.getTime()) / 86400000 + yearStart.getDay() + 1) / 7,
    );
    const weekKey = `${d.getFullYear()}-W${String(week).padStart(2, '0')}`;

    await Promise.all([
      this.redis.zincrby(`leaderboard:daily:${today}`, amount, userId),
      this.redis.zincrby(`leaderboard:weekly:${weekKey}`, amount, userId),
      this.redis.zincrby('leaderboard:alltime', amount, userId),
    ]);
  }

  private todayStr(): string {
    return new Date().toISOString().split('T')[0];
  }
}
