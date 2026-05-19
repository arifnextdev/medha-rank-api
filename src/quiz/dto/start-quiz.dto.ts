import { z } from 'zod';

export const StartQuizSchema = z.object({
  categoryId: z.string().cuid().optional(),
  questionCount: z.number().int().min(5).max(20).default(10),
});

export type StartQuizDto = z.infer<typeof StartQuizSchema>;
