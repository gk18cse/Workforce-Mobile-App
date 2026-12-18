import { z } from 'zod';

export const AUDIT_ACTION_VALUES = [
  'USER_INVITED',
  'USER_ROLE_CHANGED',
  'USER_DEACTIVATED',
  'ORG_SETTINGS_UPDATED',
  'TASK_CREATED',
  'STATUS_CHANGE',
  'STAGE_TRANSITION',
  'ASSIGNEE_CHANGED',
  'PRIORITY_CHANGED',
  'DETAILS_UPDATED',
  'ISSUE_REPORTED',
  'ISSUE_RESOLVED',
  'APPROVAL_REQUESTED',
  'APPROVAL_ACTIONED',
  'ATTACHMENT_UPLOADED',
] as const;

export const AUDIT_ENTITY_TYPES = [
  'Task',
  'Project',
  'Approval',
  'Issue',
  'User',
  'Department',
  'Workflow',
  'Organization',
] as const;

export const auditFilterSchema = z.object({
  entityId: z
    .string()
    .trim()
    .refine(
      (val) => val.length === 0 || z.string().uuid().safeParse(val).success,
      'Entity ID must be a valid UUID'
    ),
});
