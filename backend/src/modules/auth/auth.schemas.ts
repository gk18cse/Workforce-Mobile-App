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
  .email('Invalid email address')
  .max(255, 'Email must be at most 255 characters');

export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters long')
  .max(128, 'Password must be at most 128 characters long')
  .regex(/[a-z]/, 'Password must contain at least one lowercase letter')
  .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
  .regex(/[0-9]/, 'Password must contain at least one number')
  .regex(/[^A-Za-z0-9]/, 'Password must contain at least one special character');

const timezoneSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .refine(isValidTimezone, 'Invalid IANA timezone');

const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, 'Organization slug must be at least 2 characters')
  .max(80, 'Organization slug must be at most 80 characters')
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    'Organization slug must contain only lowercase letters, numbers, and hyphens'
  );

export const registerOrgSchema = z
  .object({
    organizationName: z
      .string()
      .trim()
      .min(2, 'Organization name must be at least 2 characters')
      .max(100, 'Organization name must be at most 100 characters'),
    organizationSlug: slugSchema.optional(),
    timezone: timezoneSchema.optional().default('UTC'),
    firstName: z.string().trim().min(1, 'First name is required').max(80),
    lastName: z.string().trim().min(1, 'Last name is required').max(80),
    email: emailSchema,
    password: passwordSchema,
    deviceInfo: z.string().trim().max(255).optional(),
  })
  .strict();

export const acceptInviteSchema = z
  .object({
    token: z.string().trim().min(16, 'Invalid invitation token').max(512),
    firstName: z.string().trim().min(1, 'First name is required').max(80),
    lastName: z.string().trim().min(1, 'Last name is required').max(80),
    password: passwordSchema,
    timezone: timezoneSchema.optional(),
    deviceInfo: z.string().trim().max(255).optional(),
  })
  .strict();

export const loginSchema = z
  .object({
    email: emailSchema,
    password: z.string().min(1, 'Password is required').max(128),
    deviceInfo: z.string().trim().max(255).optional(),
  })
  .strict();

export const refreshSchema = z
  .object({
    refreshToken: z.string().trim().min(16, 'Invalid refresh token').max(512),
    deviceInfo: z.string().trim().max(255).optional(),
  })
  .strict();

export const logoutSchema = z
  .object({
    refreshToken: z.string().trim().min(16, 'Invalid refresh token').max(512),
    pushToken: z.string().trim().min(10, 'Invalid push token').max(512).optional(),
  })
  .strict();

export const forgotPasswordSchema = z
  .object({
    email: emailSchema,
  })
  .strict();

export const resetPasswordSchema = z
  .object({
    token: z.string().trim().min(16, 'Invalid reset token').max(512),
    newPassword: passwordSchema,
  })
  .strict();

export type RegisterOrgInput = z.infer<typeof registerOrgSchema>;
export type AcceptInviteInput = z.infer<typeof acceptInviteSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type RefreshInput = z.infer<typeof refreshSchema>;
export type LogoutInput = z.infer<typeof logoutSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
