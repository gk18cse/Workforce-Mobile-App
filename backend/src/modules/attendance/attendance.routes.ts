import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { validate } from '../../middleware/validate';
import * as attendanceController from './attendance.controller';
import {
  attendanceHistoryQuerySchema,
  checkInSchema,
  checkOutSchema,
} from './attendance.schemas';

export function createAttendanceRouter(): Router {
  const router = Router();

  router.use(authenticate);

  router.get('/today', attendanceController.today);

  router.get(
    '/history',
    validate({ query: attendanceHistoryQuerySchema }),
    attendanceController.history
  );

  router.post(
    '/check-in',
    validate({ body: checkInSchema }),
    attendanceController.checkIn
  );

  router.post(
    '/check-out',
    validate({ body: checkOutSchema }),
    attendanceController.checkOut
  );

  return router;
}
