import { UserRole } from '@prisma/client';
import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { authorizeRoles } from '../../middleware/authorize';
import { uploadTaskAttachmentMiddleware } from '../../middleware/upload';
import { validate } from '../../middleware/validate';
import { uuidParamSchema } from '../../utils/schemas';
import * as issuesController from '../issues/issues.controller';
import { createIssueSchema, taskIdParamSchema } from '../issues/issues.schemas';
import * as tasksController from './tasks.controller';
import {
  attachmentParamsSchema,
  createTaskSchema,
  listTasksQuerySchema,
  updateTaskSchema,
} from './tasks.schemas';

export function createTasksRouter(): Router {
  const router = Router();

  router.use(authenticate);

  router.get(
    '/',
    validate({ query: listTasksQuerySchema }),
    tasksController.list
  );

  router.get(
    '/:id',
    validate({ params: uuidParamSchema }),
    tasksController.getById
  );

  router.post(
    '/',
    validate({ body: createTaskSchema }),
    tasksController.create
  );

  router.put(
    '/:id',
    validate({ params: uuidParamSchema, body: updateTaskSchema }),
    tasksController.update
  );

  router.delete(
    '/:id',
    authorizeRoles(UserRole.ADMIN, UserRole.MANAGER),
    validate({ params: uuidParamSchema }),
    tasksController.remove
  );

  router.post(
    '/:id/attachments',
    validate({ params: uuidParamSchema }),
    uploadTaskAttachmentMiddleware,
    tasksController.uploadAttachment
  );

  router.get(
    '/:id/attachments/:attId',
    validate({ params: attachmentParamsSchema }),
    tasksController.downloadAttachment
  );

  router.post(
    '/:taskId/issues',
    validate({ params: taskIdParamSchema, body: createIssueSchema }),
    issuesController.createForTask
  );

  return router;
}
