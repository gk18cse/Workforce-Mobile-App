import { TaskPriority, TaskStatus } from '@prisma/client';
import { z } from 'zod';
import { paginationQuerySchema } from '../../utils/schemas';

export const listTasksQuerySchema = paginationQuerySchema
  .extend({
    status: z.nativeEnum(TaskStatus).optional(),
    priority: z.nativeEnum(TaskPriority).optional(),
    projectId: z.string().uuid().optional(),
    assigneeId: z.string().uuid().optional(),
    search: z.string().trim().max(100).optional(),
  })
  .strict();

export const createTaskSchema = z
  .object({
    title: z.string().trim().min(2, 'Task title must be at least 2 characters').max(200),
    description: z.string().trim().max(5000).nullable().optional(),
    projectId: z.string().uuid().nullable().optional(),
    workflowId: z.string().uuid(),
    currentStageId: z.string().uuid().optional(),
    assigneeId: z.string().uuid().nullable().optional(),
    priority: z.nativeEnum(TaskPriority).optional().default(TaskPriority.MEDIUM),
    status: z.nativeEnum(TaskStatus).optional().default(TaskStatus.TODO),
    dueDate: z.coerce.date().nullable().optional(),
    estimatedHours: z.number().min(0).max(10000).nullable().optional(),
    tags: z.string().trim().max(255).nullable().optional(),
  })
  .strict();

export const updateTaskSchema = z
  .object({
    version: z.number().int().positive('Task version is required for optimistic locking'),
    title: z.string().trim().min(2).max(200).optional(),
    description: z.string().trim().max(5000).nullable().optional(),
    projectId: z.string().uuid().nullable().optional(),
    workflowId: z.string().uuid().optional(),
    currentStageId: z.string().uuid().optional(),
    assigneeId: z.string().uuid().nullable().optional(),
    priority: z.nativeEnum(TaskPriority).optional(),
    status: z.nativeEnum(TaskStatus).optional(),
    dueDate: z.coerce.date().nullable().optional(),
    estimatedHours: z.number().min(0).max(10000).nullable().optional(),
    actualHours: z.number().min(0).max(10000).nullable().optional(),
    tags: z.string().trim().max(255).nullable().optional(),
  })
  .strict();

export const attachmentParamsSchema = z
  .object({
    id: z.string().uuid('Invalid task ID'),
    attId: z.string().uuid('Invalid attachment ID'),
  })
  .strict();

export type ListTasksQuery = z.infer<typeof listTasksQuerySchema>;
export type CreateTaskInput = z.infer<typeof createTaskSchema>;
export type UpdateTaskInput = z.infer<typeof updateTaskSchema>;
