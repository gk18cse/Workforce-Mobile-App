import { AuditAction } from '@prisma/client';
import { z } from 'zod';
import { paginationQuerySchema } from '../../utils/schemas';

export const listAuditLogsQuerySchema = paginationQuerySchema
  .extend({
    entityType: z.string().trim().max(50).optional(),
    entityId: z.string().uuid().optional(),
    action: z.nativeEnum(AuditAction).optional(),
    actorId: z.string().uuid().optional(),
  })
  .strict();

export type ListAuditLogsQuery = z.infer<typeof listAuditLogsQuerySchema>;
