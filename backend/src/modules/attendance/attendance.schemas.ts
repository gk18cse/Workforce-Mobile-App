import { z } from 'zod';
import { paginationQuerySchema, timezoneSchema } from '../../utils/schemas';

export const checkInSchema = z
  .object({
    timezone: timezoneSchema.optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

export const checkOutSchema = z
  .object({
    notes: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

export const attendanceHistoryQuerySchema = paginationQuerySchema
  .extend({
    userId: z.string().uuid().optional(),
    startDate: z.coerce.date().optional(),
    endDate: z.coerce.date().optional(),
  })
  .strict();

export type CheckInInput = z.infer<typeof checkInSchema>;
export type CheckOutInput = z.infer<typeof checkOutSchema>;
export type AttendanceHistoryQuery = z.infer<typeof attendanceHistoryQuerySchema>;
