import { z } from 'zod';

export const MAX_CALENDAR_RANGE_DAYS = 90;
const MAX_CALENDAR_RANGE_MS = MAX_CALENDAR_RANGE_DAYS * 24 * 60 * 60 * 1000;

function parseBoundaryDate(value: string, boundary: 'start' | 'end'): Date | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const suffix = boundary === 'start' ? 'T00:00:00.000Z' : 'T23:59:59.999Z';
    const d = new Date(`${trimmed}${suffix}`);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(trimmed);
  return Number.isNaN(d.getTime()) ? null : d;
}

export const calendarDateRangeSchema = z
  .object({
    startDate: z.string().trim().min(1, 'Start date is required'),
    endDate: z.string().trim().min(1, 'End date is required'),
  })
  .superRefine((data, ctx) => {
    const start = parseBoundaryDate(data.startDate, 'start');
    const end = parseBoundaryDate(data.endDate, 'end');

    if (!start) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Enter a valid start date',
        path: ['startDate'],
      });
      return;
    }

    if (!end) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Enter a valid end date',
        path: ['endDate'],
      });
      return;
    }

    if (end.getTime() < start.getTime()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'End date cannot be earlier than start date',
        path: ['endDate'],
      });
      return;
    }

    if (end.getTime() - start.getTime() > MAX_CALENDAR_RANGE_MS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Calendar date range cannot exceed ${MAX_CALENDAR_RANGE_DAYS} days`,
        path: ['endDate'],
      });
    }
  });

export function toUtcRangeIso(
  startYmd: string,
  endYmd: string
): { startDate: string; endDate: string } | null {
  const start = parseBoundaryDate(startYmd, 'start');
  const end = parseBoundaryDate(endYmd, 'end');
  if (!start || !end) return null;
  return {
    startDate: start.toISOString(),
    endDate: end.toISOString(),
  };
}
