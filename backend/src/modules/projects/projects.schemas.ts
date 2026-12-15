import { ProjectStatus } from '@prisma/client';
import { z } from 'zod';
import { paginationQuerySchema } from '../../utils/schemas';

export const listProjectsQuerySchema = paginationQuerySchema
  .extend({
    status: z.nativeEnum(ProjectStatus).optional(),
    departmentId: z.string().uuid().optional(),
    search: z.string().trim().max(100).optional(),
  })
  .strict();

const optionalDateSchema = z.coerce.date().nullable().optional();

export const createProjectSchema = z
  .object({
    name: z.string().trim().min(2, 'Project name must be at least 2 characters').max(120),
    description: z.string().trim().max(5000).nullable().optional(),
    departmentId: z.string().uuid().nullable().optional(),
    managerId: z.string().uuid().nullable().optional(),
    status: z.nativeEnum(ProjectStatus).optional().default(ProjectStatus.PLANNING),
    startDate: optionalDateSchema,
    deadline: optionalDateSchema,
  })
  .strict()
  .refine(
    (data) => !data.startDate || !data.deadline || data.deadline >= data.startDate,
    { message: 'Deadline cannot be earlier than start date', path: ['deadline'] }
  );

export const updateProjectSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    description: z.string().trim().max(5000).nullable().optional(),
    departmentId: z.string().uuid().nullable().optional(),
    managerId: z.string().uuid().nullable().optional(),
    status: z.nativeEnum(ProjectStatus).optional(),
    startDate: optionalDateSchema,
    deadline: optionalDateSchema,
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided',
  });

export type ListProjectsQuery = z.infer<typeof listProjectsQuerySchema>;
export type CreateProjectInput = z.infer<typeof createProjectSchema>;
export type UpdateProjectInput = z.infer<typeof updateProjectSchema>;
