import { z } from 'zod';

function isValidIanaTimezone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const inviteUserSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, 'Email address is required')
    .email('Enter a valid email address')
    .max(255, 'Email must be at most 255 characters'),
  role: z.enum(['ADMIN', 'MANAGER', 'EMPLOYEE']),
  departmentId: z.string().trim().optional(),
});

export const updateUserSchema = z.object({
  firstName: z
    .string()
    .trim()
    .min(1, 'First name is required')
    .max(80, 'First name must be at most 80 characters'),
  lastName: z
    .string()
    .trim()
    .min(1, 'Last name is required')
    .max(80, 'Last name must be at most 80 characters'),
  role: z.enum(['ADMIN', 'MANAGER', 'EMPLOYEE']),
  departmentId: z.string().trim().optional(),
  timezone: z
    .string()
    .trim()
    .min(1, 'Timezone is required')
    .max(64, 'Timezone must be at most 64 characters')
    .refine(isValidIanaTimezone, 'Enter a valid IANA timezone (e.g. UTC, Asia/Kolkata)'),
});

export type InviteUserFormValues = z.infer<typeof inviteUserSchema>;
export type UpdateUserFormValues = z.infer<typeof updateUserSchema>;
