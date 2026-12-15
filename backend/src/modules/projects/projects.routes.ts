import { UserRole } from '@prisma/client';
import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { authorizeRoles } from '../../middleware/authorize';
import { validate } from '../../middleware/validate';
import { uuidParamSchema } from '../../utils/schemas';
import * as projectsController from './projects.controller';
import {
  createProjectSchema,
  listProjectsQuerySchema,
  updateProjectSchema,
} from './projects.schemas';

export function createProjectsRouter(): Router {
  const router = Router();

  router.use(authenticate);

  router.get(
    '/',
    validate({ query: listProjectsQuerySchema }),
    projectsController.list
  );

  router.get(
    '/:id',
    validate({ params: uuidParamSchema }),
    projectsController.getById
  );

  router.post(
    '/',
    authorizeRoles(UserRole.ADMIN, UserRole.MANAGER),
    validate({ body: createProjectSchema }),
    projectsController.create
  );

  router.put(
    '/:id',
    authorizeRoles(UserRole.ADMIN, UserRole.MANAGER),
    validate({ params: uuidParamSchema, body: updateProjectSchema }),
    projectsController.update
  );

  router.delete(
    '/:id',
    authorizeRoles(UserRole.ADMIN, UserRole.MANAGER),
    validate({ params: uuidParamSchema }),
    projectsController.remove
  );

  return router;
}
