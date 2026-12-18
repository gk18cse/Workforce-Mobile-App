import { z } from 'zod';
import type { ApprovalStatus } from '../../types/workforce';

export const APPROVAL_STATUS_VALUES: readonly ApprovalStatus[] = [
  'PENDING',
  'APPROVED',
  'REJECTED',
];

export const approvalDecisionSchema = z
  .object({
    decision: z.enum(['APPROVED', 'REJECTED']),
    comments: z
      .string()
      .trim()
      .max(2000, 'Comments must be at most 2000 characters')
      .optional(),
  })
  .refine(
    (data) => {
      if (data.decision === 'REJECTED') {
        return Boolean(data.comments && data.comments.trim().length >= 2);
      }
      return true;
    },
    {
      message: 'Please provide a rejection reason (at least 2 characters)',
      path: ['comments'],
    }
  );

export type ApprovalDecisionFormValues = z.infer<typeof approvalDecisionSchema>;
