import { z } from 'zod';

export const MAX_CALENDAR_RANGE_DAYS = 90;
const MAX_CALENDAR_RANGE_MS = MAX_CALENDAR_RANGE_DAYS * 24 * 60 * 60 * 1000;

export const calendarEventsQuerySchema = z
  .object({
    startDate: z.coerce.date().optional(),
    endDate: z.coerce.date().optional(),
  })
  .strict()
  .refine(
    (data) => !data.startDate || !data.endDate || data.endDate >= data.startDate,
    { message: 'endDate cannot be earlier than startDate', path: ['endDate'] }
  )
  .refine(
    (data) =>
      !data.startDate ||
      !data.endDate ||
      data.endDate.getTime() - data.startDate.getTime() <= MAX_CALENDAR_RANGE_MS,
    {
      message: `Calendar date range cannot exceed ${MAX_CALENDAR_RANGE_DAYS} days`,
      path: ['endDate'],
    }
  );

export type CalendarEventsQuery = z.infer<typeof calendarEventsQuerySchema>;
