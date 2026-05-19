import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from 'src/prisma/prisma.service';
import { XpService } from './xp.service';
import { Cron } from '@nestjs/schedule';

const MILESTONES: Record<number, { coins: number; xp: number }> = {
  3:  { coins: 20,  xp: 0   },
  7:  { coins: 50,  xp: 50  },
  14: { coins: 100, xp: 100 },
  30: { coins: 300, xp: 200 },
};

@Injectable()
export class StreakService {
  private readonly logger = new Logger(StreakService.name);

  constructor(
    private prisma: PrismaService,
    private xpService: XpService,
  ) {}

  async updateStreak(userId: string): Promise<{ streak: number; milestoneReached?: number }> {
    const profile = await this.prisma.userProfile.findUnique({ where: { userId } });
    const today = this.today();
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);

    const todayLogin = await this.prisma.dailyLogin.findUnique({
      where: { userId_date: { userId, date: today } },
    });
    if (todayLogin) return { streak: profile?.streak ?? 0 };

    await this.prisma.dailyLogin.create({ data: { userId, date: today } });

    const yesterdayLogin = await this.prisma.dailyLogin.findUnique({
      where: { userId_date: { userId, date: yesterday } },
    });

    const newStreak = yesterdayLogin ? (profile?.streak ?? 0) + 1 : 1;

    await this.prisma.userProfile.upsert({
      where: { userId },
      update: { streak: newStreak, lastActiveDate: new Date() },
      create: { userId, streak: newStreak, lastActiveDate: new Date() },
    });

    if (MILESTONES[newStreak]) {
      await this.awardMilestone(userId, newStreak);
      return { streak: newStreak, milestoneReached: newStreak };
    }

    return { streak: newStreak };
  }

  private async awardMilestone(userId: string, streak: number) {
    const reward = MILESTONES[streak];
    await this.prisma.$transaction([
      this.prisma.userProfile.update({
        where: { userId },
        data: { coins: { increment: reward.coins } },
      }),
      this.prisma.coinTransaction.create({
        data: {
          userId,
          amount: reward.coins,
          type: 'STREAK_BONUS',
          description: `${streak}-day streak bonus`,
        },
      }),
    ]);
    if (reward.xp > 0) await this.xpService.addXp(userId, reward.xp);
  }

  // Runs at 00:01 Bangladesh time (18:01 UTC)
  @Cron('1 18 * * *')
  async resetExpiredStreaks() {
    const yesterday = this.today();
    yesterday.setDate(yesterday.getDate() - 1);

    const expiredUsers = await this.prisma.userProfile.findMany({
      where: { streak: { gt: 0 }, lastActiveDate: { lt: yesterday } },
      select: { userId: true },
    });

    if (!expiredUsers.length) return;

    await this.prisma.userProfile.updateMany({
      where: { userId: { in: expiredUsers.map((u) => u.userId) } },
      data: { streak: 0 },
    });

    this.logger.log(`Reset streaks for ${expiredUsers.length} users`);
  }

  private today(): Date {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }
}
