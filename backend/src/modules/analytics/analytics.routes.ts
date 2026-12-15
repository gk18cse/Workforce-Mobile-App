import { UserRole } from '@prisma/client';
import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { authorizeRoles } from '../../middleware/authorize';
import { validate } from '../../middleware/validate';
import * as analyticsController from './analytics.controller';
import { analyticsReportsQuerySchema } from './analytics.schemas';

export function createAnalyticsRouter(): Router {
  const router = Router();

  router.use(authenticate);

  router.get('/dashboard', analyticsController.dashboard);

  router.get(
    '/reports',
    authorizeRoles(UserRole.ADMIN, UserRole.MANAGER),
    validate({ query: analyticsReportsQuerySchema }),
    analyticsController.reports
  );

  return router;
}
