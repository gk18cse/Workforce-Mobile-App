import { UserRole } from '@prisma/client';
import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { authorizeRoles } from '../../middleware/authorize';
import { validate } from '../../middleware/validate';
import { uuidParamSchema } from '../../utils/schemas';
import * as workflowsController from './workflows.controller';
import {
  createWorkflowSchema,
  listWorkflowsQuerySchema,
  reorderStagesSchema,
  updateWorkflowSchema,
} from './workflows.schemas';

export function createWorkflowsRouter(): Router {
  const router = Router();

  router.use(authenticate);

  router.get(
    '/',
    validate({ query: listWorkflowsQuerySchema }),
    workflowsController.list
  );

  router.get(
    '/:id',
    validate({ params: uuidParamSchema }),
    workflowsController.getById
  );

  router.post(
    '/',
    authorizeRoles(UserRole.ADMIN, UserRole.MANAGER),
    validate({ body: createWorkflowSchema }),
    workflowsController.create
  );

  router.put(
    '/:id',
    authorizeRoles(UserRole.ADMIN, UserRole.MANAGER),
    validate({ params: uuidParamSchema, body: updateWorkflowSchema }),
    workflowsController.update
  );

  router.put(
    '/:id/stages/reorder',
    authorizeRoles(UserRole.ADMIN, UserRole.MANAGER),
    validate({ params: uuidParamSchema, body: reorderStagesSchema }),
    workflowsController.reorderStages
  );

  router.delete(
    '/:id',
    authorizeRoles(UserRole.ADMIN),
    validate({ params: uuidParamSchema }),
    workflowsController.remove
  );

  return router;
}
