import { UserRole } from '@prisma/client';
import { z } from 'zod';
import { paginationQuerySchema, timezoneSchema } from '../../utils/schemas';

export const listUsersQuerySchema = paginationQuerySchema
  .extend({
    role: z.nativeEnum(UserRole).optional(),
    departmentId: z.string().uuid().optional(),
    isActive: z.enum(['true', 'false']).optional(),
    search: z.string().trim().max(100).optional(),
  })
  .strict();

export const inviteUserSchema = z
  .object({
    email: z.string().trim().toLowerCase().email('Invalid email address').max(255),
    role: z.nativeEnum(UserRole).default(UserRole.EMPLOYEE),
    departmentId: z.string().uuid().nullable().optional(),
  })
  .strict();

export const updateUserSchema = z
  .object({
    firstName: z.string().trim().min(1).max(80).optional(),
    lastName: z.string().trim().min(1).max(80).optional(),
    role: z.nativeEnum(UserRole).optional(),
    departmentId: z.string().uuid().nullable().optional(),
    timezone: timezoneSchema.optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided',
  });

export const updateUserStatusSchema = z
  .object({
    isActive: z.boolean(),
  })
  .strict();

export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;
export type InviteUserInput = z.infer<typeof inviteUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
export type UpdateUserStatusInput = z.infer<typeof updateUserStatusSchema>;
