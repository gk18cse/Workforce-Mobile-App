import { z } from 'zod';
import type { IssuePriority, IssueStatus } from '../../types/workforce';

export const ISSUE_PRIORITY_VALUES: readonly IssuePriority[] = [
  'LOW',
  'MEDIUM',
  'HIGH',
  'CRITICAL',
];

export const ISSUE_STATUS_VALUES: readonly IssueStatus[] = [
  'OPEN',
  'IN_PROGRESS',
  'RESOLVED',
  'CLOSED',
];

export const createIssueSchema = z.object({
  taskId: z.string().trim().min(1, 'Please select a task to report against'),
  title: z
    .string()
    .trim()
    .min(2, 'Issue title must be at least 2 characters')
    .max(200, 'Issue title must be at most 200 characters'),
  description: z
    .string()
    .trim()
    .min(2, 'Issue description must be at least 2 characters')
    .max(5000, 'Issue description must be at most 5000 characters'),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']),
});

export const resolveIssueSchema = z.object({
  resolutionDetails: z
    .string()
    .trim()
    .min(2, 'Resolution details must be at least 2 characters')
    .max(5000, 'Resolution details must be at most 5000 characters'),
  status: z.enum(['RESOLVED', 'CLOSED']),
});

export type CreateIssueFormValues = z.infer<typeof createIssueSchema>;
export type ResolveIssueFormValues = z.infer<typeof resolveIssueSchema>;
