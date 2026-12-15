import { z } from 'zod';
import { safeHttpUrlSchema, timezoneSchema } from '../../utils/schemas';
import { passwordSchema } from '../auth/auth.schemas';

export const updateProfileSchema = z
  .object({
    firstName: z.string().trim().min(1).max(80).optional(),
    lastName: z.string().trim().min(1).max(80).optional(),
    timezone: timezoneSchema.optional(),
    avatarUrl: safeHttpUrlSchema.nullable().optional(),
    preferences: z
      .object({
        emailNotifications: z.boolean().optional(),
        pushNotifications: z.boolean().optional(),
        theme: z.enum(['system', 'light', 'dark']).optional(),
      })
      .strict()
      .optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided',
  });

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required').max(128),
    newPassword: passwordSchema,
  })
  .strict();

export const updateOrganizationSchema = z
  .object({
    name: z.string().trim().min(2).max(100).optional(),
    timezone: timezoneSchema.optional(),
    logoUrl: safeHttpUrlSchema.nullable().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided',
  });

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type UpdateOrganizationInput = z.infer<typeof updateOrganizationSchema>;
