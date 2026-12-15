import { UserRole } from '@prisma/client';
import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { authorizeRoles } from '../../middleware/authorize';
import { validate } from '../../middleware/validate';
import { uuidParamSchema } from '../../utils/schemas';
import * as approvalsController from './approvals.controller';
import { approvalDecisionSchema, listApprovalsQuerySchema } from './approvals.schemas';

export function createApprovalsRouter(): Router {
  const router = Router();

  router.use(authenticate, authorizeRoles(UserRole.ADMIN, UserRole.MANAGER));

  router.get(
    '/',
    validate({ query: listApprovalsQuerySchema }),
    approvalsController.list
  );

  router.put(
    '/:id/decision',
    validate({ params: uuidParamSchema, body: approvalDecisionSchema }),
    approvalsController.decide
  );

  return router;
}
