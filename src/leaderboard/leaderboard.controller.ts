import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { LeaderboardService } from './leaderboard.service';
import { AuthenticateRequest } from 'src/auth/types/types.d';

@Controller('leaderboard')
export class LeaderboardController {
  constructor(private leaderboard: LeaderboardService) {}

  @Get()
  getTop(@Query('period') period: 'daily' | 'weekly' | 'alltime' = 'daily') {
    return this.leaderboard.getTopN(period, 100);
  }

  @Get('me')
  @UseGuards(AuthGuard('jwt'))
  getMyRank(
    @Req() req: AuthenticateRequest,
    @Query('period') period: 'daily' | 'weekly' | 'alltime' = 'daily',
  ) {
    return this.leaderboard.getUserRank(req.user!.userId, period);
  }
}
