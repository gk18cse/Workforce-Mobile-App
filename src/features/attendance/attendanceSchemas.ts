import { z } from 'zod';

function isValidIanaTimezone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const attendanceActionSchema = z.object({
  timezone: z
    .string()
    .trim()
    .min(1, 'Timezone is required')
    .max(64, 'Timezone must be at most 64 characters')
    .refine(isValidIanaTimezone, 'Enter a valid IANA timezone (e.g. UTC, Asia/Kolkata)')
    .optional(),
  notes: z
    .string()
    .trim()
    .max(1000, 'Notes must be at most 1000 characters')
    .optional(),
});

export const attendanceDateRangeSchema = z
  .object({
    startDate: z.string().trim().optional(),
    endDate: z.string().trim().optional(),
  })
  .refine(
    (data) => {
      if (!data.startDate || !data.endDate) return true;
      return new Date(data.endDate) >= new Date(data.startDate);
    },
    {
      message: 'End date cannot be earlier than start date',
      path: ['endDate'],
    }
  );

export type AttendanceActionFormValues = z.infer<typeof attendanceActionSchema>;
export type AttendanceDateRangeValues = z.infer<typeof attendanceDateRangeSchema>;
