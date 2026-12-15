import { IssuePriority, IssueStatus } from '@prisma/client';
import { z } from 'zod';
import { paginationQuerySchema } from '../../utils/schemas';

export const taskIdParamSchema = z
  .object({
    taskId: z.string().uuid('Invalid task ID'),
  })
  .strict();

export const listIssuesQuerySchema = paginationQuerySchema
  .extend({
    status: z.nativeEnum(IssueStatus).optional(),
    priority: z.nativeEnum(IssuePriority).optional(),
    taskId: z.string().uuid().optional(),
  })
  .strict();

export const createIssueSchema = z
  .object({
    title: z.string().trim().min(2, 'Issue title must be at least 2 characters').max(200),
    description: z.string().trim().min(2, 'Issue description is required').max(5000),
    priority: z.nativeEnum(IssuePriority).optional().default(IssuePriority.HIGH),
  })
  .strict();

export const resolveIssueSchema = z
  .object({
    resolutionDetails: z
      .string()
      .trim()
      .min(2, 'Resolution details are required')
      .max(5000),
    status: z
      .enum([IssueStatus.RESOLVED, IssueStatus.CLOSED])
      .optional()
      .default(IssueStatus.RESOLVED),
  })
  .strict();

export type ListIssuesQuery = z.infer<typeof listIssuesQuerySchema>;
export type CreateIssueInput = z.infer<typeof createIssueSchema>;
export type ResolveIssueInput = z.infer<typeof resolveIssueSchema>;
