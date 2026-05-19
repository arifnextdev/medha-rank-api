import { z } from 'zod';

export const LeaderboardQuerySchema = z.object({
  period: z.enum(['daily', 'weekly', 'alltime']).default('daily'),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

export type LeaderboardQueryDto = z.infer<typeof LeaderboardQuerySchema>;
