import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from 'src/prisma/prisma.service';
import { XpService } from 'src/rewards/xp.service';
import { StreakService } from 'src/rewards/streak.service';
import { LeaderboardService } from 'src/leaderboard/leaderboard.service';
import { CompleteSessionDto } from './dto/complete-session.dto';

const XP_PER_CORRECT = 10;
const XP_QUIZ_COMPLETE = 5;
const XP_PERFECT_SCORE = 20;
const XP_FIRST_QUIZ_TODAY = 15;
const COINS_PER_CORRECT = 2;
const COINS_QUIZ_COMPLETE = 5;

@Injectable()
export class QuizService {
  constructor(
    private prisma: PrismaService,
    private xpService: XpService,
    private streakService: StreakService,
    private leaderboardService: LeaderboardService,
  ) {}

  async getCategories() {
    return this.prisma.quizCategory.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: 'asc' },
      select: { id: true, name: true, namebn: true, icon: true, color: true },
    });
  }

  async startSession(userId: string, categoryId?: string, questionCount = 10) {
    if (categoryId) {
      const cat = await this.prisma.quizCategory.findUnique({
        where: { id: categoryId, isActive: true },
      });
      if (!cat) throw new NotFoundException('Category not found');
    }

    const questions = await this.prisma.$queryRawUnsafe<
      { id: string; question: string; optionA: string; optionB: string; optionC: string; optionD: string; difficulty: string }[]
    >(
      `SELECT id, question, "optionA", "optionB", "optionC", "optionD", difficulty
       FROM quiz_questions
       WHERE is_active = true ${categoryId ? `AND "categoryId" = '${categoryId}'` : ''}
       ORDER BY RANDOM()
       LIMIT ${questionCount}`,
    );

    if (!questions.length) throw new NotFoundException('No questions available for this category');

    const session = await this.prisma.quizSession.create({
      data: {
        userId,
        categoryId: categoryId ?? null,
        totalQuestions: questions.length,
        status: 'IN_PROGRESS',
      },
    });

    return { sessionId: session.id, questions };
  }

  async completeSession(userId: string, sessionId: string, dto: CompleteSessionDto) {
    const session = await this.prisma.quizSession.findUnique({
      where: { id: sessionId },
    });

    if (!session || session.userId !== userId) throw new NotFoundException('Session not found');
    if (session.status !== 'IN_PROGRESS') throw new BadRequestException('Session already completed');

    // Anti-cheat: minimum 1s per question
    const totalMs = dto.answers.reduce((sum, a) => sum + (a.timeTakenMs ?? 2000), 0);
    if (totalMs < dto.answers.length * 1000) {
      throw new BadRequestException('Answer speed is suspicious');
    }

    const questions = await this.prisma.quizQuestion.findMany({
      where: { id: { in: dto.answers.map((a) => a.questionId) } },
      select: { id: true, correctAnswer: true, explanation: true },
    });
    const qMap = new Map(questions.map((q) => [q.id, q]));

    let correctCount = 0;
    const answerRecords = [];
    const results = [];

    for (const ans of dto.answers) {
      const q = qMap.get(ans.questionId);
      const isCorrect = q?.correctAnswer === ans.selectedAnswer;
      if (isCorrect) correctCount++;
      answerRecords.push({
        sessionId,
        questionId: ans.questionId,
        selectedAnswer: ans.selectedAnswer,
        isCorrect,
        timeTakenMs: ans.timeTakenMs,
      });
      results.push({
        questionId: ans.questionId,
        isCorrect,
        correctAnswer: q?.correctAnswer ?? null,
        explanation: q?.explanation ?? null,
      });
    }

    // Check first quiz of the day
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todaySessionCount = await this.prisma.quizSession.count({
      where: { userId, status: 'COMPLETED', completedAt: { gte: today } },
    });
    const isFirstToday = todaySessionCount === 0;
    const isPerfect = correctCount === dto.answers.length;

    let xpEarned = correctCount * XP_PER_CORRECT + XP_QUIZ_COMPLETE;
    if (isPerfect) xpEarned += XP_PERFECT_SCORE;
    if (isFirstToday) xpEarned += XP_FIRST_QUIZ_TODAY;

    const coinsEarned = correctCount * COINS_PER_CORRECT + COINS_QUIZ_COMPLETE;

    await this.prisma.$transaction([
      this.prisma.quizAnswer.createMany({ data: answerRecords }),
      this.prisma.quizSession.update({
        where: { id: sessionId },
        data: {
          correctCount,
          score: xpEarned,
          status: 'COMPLETED',
          completedAt: new Date(),
          durationSecs: Math.floor(totalMs / 1000),
        },
      }),
      this.prisma.userProfile.upsert({
        where: { userId },
        update: { coins: { increment: coinsEarned } },
        create: { userId, coins: coinsEarned },
      }),
      this.prisma.coinTransaction.create({
        data: { userId, amount: coinsEarned, type: 'QUIZ_COMPLETE', referenceId: sessionId },
      }),
    ]);

    await this.xpService.addXp(userId, xpEarned);

    const streakResult = await this.streakService.updateStreak(userId);

    return {
      score: xpEarned,
      correctCount,
      totalQuestions: dto.answers.length,
      xpEarned,
      coinsEarned,
      streak: streakResult.streak,
      milestoneReached: streakResult.milestoneReached ?? null,
      results,
    };
  }

  async getSessionHistory(userId: string, page = 1, limit = 20) {
    const skip = (page - 1) * limit;
    return this.prisma.quizSession.findMany({
      where: { userId, status: 'COMPLETED' },
      orderBy: { completedAt: 'desc' },
      skip,
      take: limit,
      select: {
        id: true,
        score: true,
        correctCount: true,
        totalQuestions: true,
        durationSecs: true,
        completedAt: true,
        category: { select: { name: true, namebn: true, icon: true } },
      },
    });
  }
}
