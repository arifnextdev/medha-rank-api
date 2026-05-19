import { Module } from '@nestjs/common';
import { XpService } from './xp.service';
import { StreakService } from './streak.service';
import { RewardsController } from './rewards.controller';
import { PrismaModule } from 'src/prisma/prisma.module';

@Module({
  imports: [PrismaModule],
  providers: [XpService, StreakService],
  controllers: [RewardsController],
  exports: [XpService, StreakService],
})
export class RewardsModule {}
