import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { validate } from '../../middleware/validate';
import * as auditController from './audit.controller';
import { listAuditLogsQuerySchema } from './audit.schemas';

export function createAuditRouter(): Router {
  const router = Router();

  router.use(authenticate);

  router.get(
    '/',
    validate({ query: listAuditLogsQuerySchema }),
    auditController.list
  );

  return router;
}
