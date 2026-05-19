import {
  Controller,
  Post,
  Get,
  Req,
  UseGuards,
  TooManyRequestsException,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { PrismaService } from 'src/prisma/prisma.service';
import { RedisService } from 'src/common/redis/redis.service';
import { AuthenticateRequest } from 'src/auth/types/types.d';

@Controller('rewards')
@UseGuards(AuthGuard('jwt'))
export class RewardsController {
  constructor(
    private prisma: PrismaService,
    private redis: RedisService,
  ) {}

  @Post('ad-reward')
  async claimAdReward(@Req() req: AuthenticateRequest) {
    const userId = req.user!.userId;
    const today = new Date().toISOString().split('T')[0];
    const key = `ad_reward:${userId}:${today}`;

    const count = await this.redis.incr(key);
    await this.redis.expire(key, 86400);

    if (count > 5) {
      throw new TooManyRequestsException('Daily ad reward limit reached');
    }

    await this.prisma.$transaction([
      this.prisma.userProfile.upsert({
        where: { userId },
        update: { coins: { increment: 10 } },
        create: { userId, coins: 10 },
      }),
      this.prisma.coinTransaction.create({
        data: { userId, amount: 10, type: 'REWARDED_AD' },
      }),
    ]);

    return { coinsEarned: 10, remainingToday: 5 - count };
  }

  @Post('daily-checkin')
  async dailyCheckin(@Req() req: AuthenticateRequest) {
    const userId = req.user!.userId;
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const existing = await this.prisma.dailyLogin.findUnique({
      where: { userId_date: { userId, date: today } },
    });
    if (existing) return { alreadyClaimed: true };

    await this.prisma.$transaction([
      this.prisma.dailyLogin.create({ data: { userId, date: today } }),
      this.prisma.userProfile.upsert({
        where: { userId },
        update: { coins: { increment: 5 }, xp: { increment: 10 } },
        create: { userId, coins: 5, xp: 10 },
      }),
      this.prisma.coinTransaction.create({
        data: { userId, amount: 5, type: 'DAILY_LOGIN' },
      }),
    ]);

    return { alreadyClaimed: false, coinsEarned: 5, xpEarned: 10 };
  }

  @Get('my-stats')
  async getMyStats(@Req() req: AuthenticateRequest) {
    const userId = req.user!.userId;
    const profile = await this.prisma.userProfile.findUnique({
      where: { userId },
    });
    if (!profile) return { coins: 0, xp: 0, streak: 0, referralCode: null };

    return {
      coins: profile.coins,
      xp: profile.xp,
      streak: profile.streak,
      referralCode: profile.referralCode,
    };
  }
}
