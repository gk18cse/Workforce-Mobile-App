import { UserRole } from '@prisma/client';
import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { authorizeRoles } from '../../middleware/authorize';
import { validate } from '../../middleware/validate';
import { uuidParamSchema } from '../../utils/schemas';
import * as departmentsController from './departments.controller';
import {
  createDepartmentSchema,
  listDepartmentsQuerySchema,
  updateDepartmentSchema,
} from './departments.schemas';

export function createDepartmentsRouter(): Router {
  const router = Router();

  router.use(authenticate);

  router.get(
    '/',
    validate({ query: listDepartmentsQuerySchema }),
    departmentsController.list
  );

  router.get(
    '/:id',
    validate({ params: uuidParamSchema }),
    departmentsController.getById
  );

  router.post(
    '/',
    authorizeRoles(UserRole.ADMIN),
    validate({ body: createDepartmentSchema }),
    departmentsController.create
  );

  router.put(
    '/:id',
    authorizeRoles(UserRole.ADMIN),
    validate({ params: uuidParamSchema, body: updateDepartmentSchema }),
    departmentsController.update
  );

  router.delete(
    '/:id',
    authorizeRoles(UserRole.ADMIN),
    validate({ params: uuidParamSchema }),
    departmentsController.remove
  );

  return router;
}
