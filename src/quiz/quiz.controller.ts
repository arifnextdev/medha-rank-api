import {
  Controller,
  Get,
  Post,
  Param,
  Body,
  Query,
  Req,
  UseGuards,
  UsePipes,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { QuizService } from './quiz.service';
import { StartQuizSchema, StartQuizDto } from './dto/start-quiz.dto';
import { CompleteSessionSchema, CompleteSessionDto } from './dto/complete-session.dto';
import { ZodValidationPipe } from 'src/common/pipes/zod-validation.pipe';
import { AuthenticateRequest } from 'src/auth/types/types.d';

@Controller('quiz')
@UseGuards(AuthGuard('jwt'))
export class QuizController {
  constructor(private quizService: QuizService) {}

  @Get('categories')
  getCategories() {
    return this.quizService.getCategories();
  }

  @Post('start')
  @UsePipes(new ZodValidationPipe(StartQuizSchema))
  startSession(@Req() req: AuthenticateRequest, @Body() dto: StartQuizDto) {
    return this.quizService.startSession(req.user!.userId, dto.categoryId, dto.questionCount);
  }

  @Post('sessions/:sessionId/complete')
  @UsePipes(new ZodValidationPipe(CompleteSessionSchema))
  completeSession(
    @Req() req: AuthenticateRequest,
    @Param('sessionId') sessionId: string,
    @Body() dto: CompleteSessionDto,
  ) {
    return this.quizService.completeSession(req.user!.userId, sessionId, dto);
  }

  @Get('history')
  getHistory(
    @Req() req: AuthenticateRequest,
    @Query('page') page = '1',
    @Query('limit') limit = '20',
  ) {
    return this.quizService.getSessionHistory(req.user!.userId, parseInt(page), parseInt(limit));
  }
}
