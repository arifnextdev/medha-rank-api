import { Injectable } from '@nestjs/common';
import { PrismaService } from 'src/prisma/prisma.service';
import { RedisService } from 'src/common/redis/redis.service';

@Injectable()
export class LeaderboardService {
  constructor(
    private prisma: PrismaService,
    private redis: RedisService,
  ) {}

  async addScore(userId: string, xp: number) {
    const dailyKey = this.dailyKey();
    const weeklyKey = this.weeklyKey();

    await Promise.all([
      this.redis.zincrby(dailyKey, xp, userId),
      this.redis.zincrby(weeklyKey, xp, userId),
      this.redis.zincrby('leaderboard:alltime', xp, userId),
      this.redis.expire(dailyKey, 172800),
      this.redis.expire(weeklyKey, 1209600),
    ]);
  }

  async getTopN(period: 'daily' | 'weekly' | 'alltime', limit = 100) {
    const key = this.getKey(period);
    const raw = await this.redis.zrevrange(key, 0, limit - 1, 'WITHSCORES');

    const entries: { userId: string; score: number }[] = [];
    for (let i = 0; i < raw.length; i += 2) {
      entries.push({ userId: raw[i], score: parseInt(raw[i + 1]) });
    }

    if (!entries.length) return [];

    const userIds = entries.map((e) => e.userId);
    const users = await this.prisma.user.findMany({
      where: { id: { in: userIds } },
      select: {
        id: true,
        name: true,
        avatar: true,
        quizProfile: { select: { streak: true, xp: true } },
      },
    });
    const userMap = new Map(users.map((u) => [u.id, u]));

    return entries.map((entry, index) => {
      const u = userMap.get(entry.userId);
      return {
        rank: index + 1,
        score: entry.score,
        userId: entry.userId,
        name: u?.name ?? 'Unknown',
        avatar: u?.avatar ?? null,
        streak: u?.quizProfile?.streak ?? 0,
      };
    });
  }

  async getUserRank(userId: string, period: 'daily' | 'weekly' | 'alltime') {
    const key = this.getKey(period);
    const [rank, score] = await Promise.all([
      this.redis.zrevrank(key, userId),
      this.redis.zscore(key, userId),
    ]);
    return {
      rank: rank !== null ? rank + 1 : null,
      score: score ? parseInt(score) : 0,
    };
  }

  async snapshotDaily() {
    const today = this.todayStr();
    const top200 = await this.getTopN('daily', 200);
    if (!top200.length) return;

    await this.prisma.leaderboardEntry.createMany({
      data: top200.map((e) => ({
        userId: e.userId,
        period: 'DAILY' as const,
        periodKey: today,
        score: e.score,
        rank: e.rank,
      })),
      skipDuplicates: true,
    });
  }

  private getKey(period: string): string {
    if (period === 'daily') return this.dailyKey();
    if (period === 'weekly') return this.weeklyKey();
    return 'leaderboard:alltime';
  }

  private dailyKey(): string {
    return `leaderboard:daily:${this.todayStr()}`;
  }

  private weeklyKey(): string {
    const d = new Date();
    const yearStart = new Date(d.getFullYear(), 0, 1);
    const week = Math.ceil(
      ((d.getTime() - yearStart.getTime()) / 86400000 + yearStart.getDay() + 1) / 7,
    );
    return `leaderboard:weekly:${d.getFullYear()}-W${String(week).padStart(2, '0')}`;
  }

  private todayStr(): string {
    return new Date().toISOString().split('T')[0];
  }
}
