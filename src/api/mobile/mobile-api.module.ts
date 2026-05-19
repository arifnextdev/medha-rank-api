import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { NotificationModule } from '../../notification/notification.module';
import { QuizModule } from '../../quiz/quiz.module';
import { RewardsModule } from '../../rewards/rewards.module';
import { LeaderboardModule } from '../../leaderboard/leaderboard.module';

@Module({
  imports: [
    AuthModule,
    NotificationModule,
    QuizModule,
    RewardsModule,
    LeaderboardModule,
  ],
})
export class MobileApiModule {}
