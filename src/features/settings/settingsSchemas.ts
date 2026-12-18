import { z } from 'zod';
import { strongPasswordSchema, timezoneSchema } from '../auth/authSchemas';

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (!parsed.hostname) return false;
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

const optionalSafeUrlSchema = z
  .string()
  .trim()
  .max(500, 'URL must be at most 500 characters')
  .refine(
    (val) => val.length === 0 || isSafeHttpUrl(val),
    'URL must be a valid HTTP or HTTPS address'
  );

export const profileSettingsSchema = z.object({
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
  avatarUrl: optionalSafeUrlSchema,
  emailNotifications: z.boolean(),
  pushNotifications: z.boolean(),
  theme: z.enum(['system', 'light', 'dark']),
});

export const changePasswordSettingsSchema = z
  .object({
    currentPassword: z
      .string()
      .min(1, 'Current password is required')
      .max(128, 'Password must be at most 128 characters'),
    newPassword: strongPasswordSchema,
    confirmPassword: z.string().min(1, 'Please confirm your new password'),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'New passwords do not match',
    path: ['confirmPassword'],
  });

export const organizationSettingsSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Organization name must be at least 2 characters')
    .max(100, 'Organization name must be at most 100 characters'),
  timezone: timezoneSchema,
  logoUrl: optionalSafeUrlSchema,
});

export type ProfileSettingsFormValues = z.infer<typeof profileSettingsSchema>;
export type ChangePasswordFormValues = z.infer<typeof changePasswordSettingsSchema>;
export type OrganizationSettingsFormValues = z.infer<typeof organizationSettingsSchema>;
