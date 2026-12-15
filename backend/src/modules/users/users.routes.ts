import { UserRole } from '@prisma/client';
import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { authorizeRoles } from '../../middleware/authorize';
import { validate } from '../../middleware/validate';
import { uuidParamSchema } from '../../utils/schemas';
import * as usersController from './users.controller';
import {
  inviteUserSchema,
  listUsersQuerySchema,
  updateUserSchema,
  updateUserStatusSchema,
} from './users.schemas';

export function createUsersRouter(): Router {
  const router = Router();

  router.use(authenticate);

  router.get(
    '/',
    authorizeRoles(UserRole.ADMIN, UserRole.MANAGER),
    validate({ query: listUsersQuerySchema }),
    usersController.list
  );

  router.get(
    '/:id',
    authorizeRoles(UserRole.ADMIN, UserRole.MANAGER),
    validate({ params: uuidParamSchema }),
    usersController.getById
  );

  router.post(
    '/invite',
    authorizeRoles(UserRole.ADMIN),
    validate({ body: inviteUserSchema }),
    usersController.invite
  );

  router.put(
    '/:id',
    authorizeRoles(UserRole.ADMIN),
    validate({ params: uuidParamSchema, body: updateUserSchema }),
    usersController.update
  );

  router.patch(
    '/:id/status',
    authorizeRoles(UserRole.ADMIN),
    validate({ params: uuidParamSchema, body: updateUserStatusSchema }),
    usersController.updateStatus
  );

  return router;
}
