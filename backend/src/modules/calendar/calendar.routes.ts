import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { validate } from '../../middleware/validate';
import * as calendarController from './calendar.controller';
import { calendarEventsQuerySchema } from './calendar.schemas';

export function createCalendarRouter(): Router {
  const router = Router();

  router.use(authenticate);

  router.get(
    '/events',
    validate({ query: calendarEventsQuerySchema }),
    calendarController.events
  );

  return router;
}
