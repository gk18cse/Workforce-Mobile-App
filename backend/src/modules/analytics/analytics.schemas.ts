import { z } from 'zod';

export const analyticsReportsQuerySchema = z
  .object({
    startDate: z.coerce.date().optional(),
    endDate: z.coerce.date().optional(),
    departmentId: z.string().uuid().optional(),
  })
  .strict();

export type AnalyticsReportsQuery = z.infer<typeof analyticsReportsQuerySchema>;
