import { UserRole } from '@prisma/client';
import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { authorizeRoles } from '../../middleware/authorize';
import { validate } from '../../middleware/validate';
import { uuidParamSchema } from '../../utils/schemas';
import * as issuesController from './issues.controller';
import {
  createIssueSchema,
  listIssuesQuerySchema,
  resolveIssueSchema,
  taskIdParamSchema,
} from './issues.schemas';

export function createIssuesRouter(): Router {
  const router = Router();

  router.use(authenticate);

  router.get(
    '/',
    validate({ query: listIssuesQuerySchema }),
    issuesController.list
  );

  router.post(
    '/tasks/:taskId/issues',
    validate({ params: taskIdParamSchema, body: createIssueSchema }),
    issuesController.createForTask
  );

  router.put(
    '/:id/resolve',
    authorizeRoles(UserRole.ADMIN, UserRole.MANAGER),
    validate({ params: uuidParamSchema, body: resolveIssueSchema }),
    issuesController.resolve
  );

  return router;
}
