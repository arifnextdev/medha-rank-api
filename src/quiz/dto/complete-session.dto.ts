import { z } from 'zod';

export const AnswerItemSchema = z.object({
  questionId: z.string().cuid(),
  selectedAnswer: z.enum(['A', 'B', 'C', 'D']),
  timeTakenMs: z.number().int().min(0).optional(),
});

export const CompleteSessionSchema = z.object({
  answers: z.array(AnswerItemSchema).min(1),
});

export type AnswerItemDto = z.infer<typeof AnswerItemSchema>;
export type CompleteSessionDto = z.infer<typeof CompleteSessionSchema>;
