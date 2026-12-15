import { z } from 'zod';
import { paginationQuerySchema } from '../../utils/schemas';

export const listDepartmentsQuerySchema = paginationQuerySchema
  .extend({
    search: z.string().trim().max(100).optional(),
  })
  .strict();

export const createDepartmentSchema = z
  .object({
    name: z.string().trim().min(2, 'Department name must be at least 2 characters').max(100),
    code: z.string().trim().min(1).max(20).nullable().optional(),
    managerId: z.string().uuid().nullable().optional(),
  })
  .strict();

export const updateDepartmentSchema = z
  .object({
    name: z.string().trim().min(2).max(100).optional(),
    code: z.string().trim().min(1).max(20).nullable().optional(),
    managerId: z.string().uuid().nullable().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided',
  });

export type ListDepartmentsQuery = z.infer<typeof listDepartmentsQuerySchema>;
export type CreateDepartmentInput = z.infer<typeof createDepartmentSchema>;
export type UpdateDepartmentInput = z.infer<typeof updateDepartmentSchema>;
