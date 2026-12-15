import { UserRole } from '@prisma/client';
import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { authorizeRoles } from '../../middleware/authorize';
import { validate } from '../../middleware/validate';
import * as settingsController from './settings.controller';
import {
  changePasswordSchema,
  updateOrganizationSchema,
  updateProfileSchema,
} from './settings.schemas';

export function createSettingsRouter(): Router {
  const router = Router();

  router.use(authenticate);

  router.get('/profile', settingsController.getProfile);

  router.put(
    '/profile',
    validate({ body: updateProfileSchema }),
    settingsController.updateProfile
  );

  router.put(
    '/password',
    validate({ body: changePasswordSchema }),
    settingsController.changePassword
  );

  router.get('/org', settingsController.getOrg);

  router.put(
    '/org',
    authorizeRoles(UserRole.ADMIN),
    validate({ body: updateOrganizationSchema }),
    settingsController.updateOrg
  );

  return router;
}
