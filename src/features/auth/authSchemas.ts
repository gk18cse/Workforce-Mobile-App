import { z } from 'zod';

function isValidTimezone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, 'Email address is required')
  .max(255, 'Email must be at most 255 characters')
  .email('Enter a valid email address');

export const strongPasswordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters long')
  .max(128, 'Password must be at most 128 characters long')
  .regex(/[a-z]/, 'Password must contain at least one lowercase letter')
  .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
  .regex(/[0-9]/, 'Password must contain at least one number')
  .regex(/[^A-Za-z0-9]/, 'Password must contain at least one special character');

export const timezoneSchema = z
  .string()
  .trim()
  .min(1, 'Timezone is required')
  .max(64, 'Timezone must be at most 64 characters')
  .refine(isValidTimezone, 'Enter a valid IANA timezone (e.g. UTC, Asia/Kolkata)');

const optionalSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .refine(
    (val) => val.length === 0 || (val.length >= 2 && val.length <= 80 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(val)),
    'Organization slug must be 2–80 characters using only lowercase letters, numbers, and hyphens'
  );

export const loginFormSchema = z.object({
  email: emailSchema,
  password: z
    .string()
    .min(1, 'Password is required')
    .max(128, 'Password must be at most 128 characters'),
});

export const registerOrgFormSchema = z
  .object({
    organizationName: z
      .string()
      .trim()
      .min(2, 'Organization name must be at least 2 characters')
      .max(100, 'Organization name must be at most 100 characters'),
    organizationSlug: optionalSlugSchema,
    timezone: timezoneSchema,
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
    email: emailSchema,
    password: strongPasswordSchema,
    confirmPassword: z.string().min(1, 'Please confirm your password'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export const acceptInviteFormSchema = z
  .object({
    token: z
      .string()
      .trim()
      .min(16, 'Invitation token must be at least 16 characters')
      .max(512, 'Invitation token is too long'),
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
    timezone: timezoneSchema,
    password: strongPasswordSchema,
    confirmPassword: z.string().min(1, 'Please confirm your password'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export const forgotPasswordFormSchema = z.object({
  email: emailSchema,
});

export const resetPasswordFormSchema = z
  .object({
    token: z
      .string()
      .trim()
      .min(16, 'Reset token must be at least 16 characters')
      .max(512, 'Reset token is too long'),
    newPassword: strongPasswordSchema,
    confirmPassword: z.string().min(1, 'Please confirm your new password'),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export type LoginFormValues = z.infer<typeof loginFormSchema>;
export type RegisterOrgFormValues = z.infer<typeof registerOrgFormSchema>;
export type AcceptInviteFormValues = z.infer<typeof acceptInviteFormSchema>;
export type ForgotPasswordFormValues = z.infer<typeof forgotPasswordFormSchema>;
export type ResetPasswordFormValues = z.infer<typeof resetPasswordFormSchema>;

export function extractFieldErrors(error: z.ZodError): Record<string, string> {
  const mapped: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path[0] ? String(issue.path[0]) : 'form';
    if (!mapped[key]) {
      mapped[key] = issue.message;
    }
  }
  return mapped;
}

export function getDefaultBrowserTimezone(): string {
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (resolved && isValidTimezone(resolved)) {
      return resolved;
    }
  } catch {
    // Fallback to UTC when browser Intl timezone is unavailable.
  }
  return 'UTC';
}
