import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { validate } from '../../middleware/validate';
import { uuidParamSchema } from '../../utils/schemas';
import * as notificationsController from './notifications.controller';
import {
  listNotificationsQuerySchema,
  registerPushTokenSchema,
  unregisterPushTokenSchema,
} from './notifications.schemas';

export function createNotificationsRouter(): Router {
  const router = Router();

  router.use(authenticate);

  router.get(
    '/',
    validate({ query: listNotificationsQuerySchema }),
    notificationsController.list
  );

  router.patch('/read-all', notificationsController.markAllRead);

  router.patch(
    '/:id/read',
    validate({ params: uuidParamSchema }),
    notificationsController.markRead
  );

  router.post(
    '/push-token',
    validate({ body: registerPushTokenSchema }),
    notificationsController.registerPushToken
  );

  router.delete(
    '/push-token',
    validate({ body: unregisterPushTokenSchema }),
    notificationsController.unregisterPushToken
  );

  return router;
}
