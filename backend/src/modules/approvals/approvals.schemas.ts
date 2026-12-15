import { ApprovalStatus } from '@prisma/client';
import { z } from 'zod';
import { paginationQuerySchema } from '../../utils/schemas';

export const listApprovalsQuerySchema = paginationQuerySchema
  .extend({
    status: z.nativeEnum(ApprovalStatus).optional(),
    taskId: z.string().uuid().optional(),
  })
  .strict();

export const approvalDecisionSchema = z
  .object({
    decision: z.enum([ApprovalStatus.APPROVED, ApprovalStatus.REJECTED]),
    comments: z.string().trim().max(2000).nullable().optional(),
  })
  .strict();

export type ListApprovalsQuery = z.infer<typeof listApprovalsQuerySchema>;
export type ApprovalDecisionInput = z.infer<typeof approvalDecisionSchema>;
