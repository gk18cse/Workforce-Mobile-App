import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { AuthRateLimiters } from '../../middleware/rateLimiter';
import { validate } from '../../middleware/validate';
import * as authController from './auth.controller';
import {
  acceptInviteSchema,
  forgotPasswordSchema,
  loginSchema,
  logoutSchema,
  refreshSchema,
  registerOrgSchema,
  resetPasswordSchema,
} from './auth.schemas';

export function createAuthRouter(limiters: AuthRateLimiters): Router {
  const router = Router();

  router.post(
    '/register-org',
    limiters.register,
    validate({ body: registerOrgSchema }),
    authController.registerOrg
  );

  router.post(
    '/accept-invite',
    limiters.register,
    validate({ body: acceptInviteSchema }),
    authController.acceptInvite
  );

  router.post(
    '/login',
    limiters.login,
    validate({ body: loginSchema }),
    limiters.loginAccount,
    authController.login
  );

  router.post(
    '/refresh',
    limiters.refresh,
    validate({ body: refreshSchema }),
    authController.refresh
  );

  router.post(
    '/logout',
    limiters.refresh,
    validate({ body: logoutSchema }),
    authController.logout
  );

  router.post(
    '/forgot-password',
    limiters.passwordReset,
    validate({ body: forgotPasswordSchema }),
    authController.forgotPassword
  );

  router.post(
    '/reset-password',
    limiters.passwordReset,
    validate({ body: resetPasswordSchema }),
    authController.resetPassword
  );

  router.get('/me', authenticate, authController.me);

  return router;
}
