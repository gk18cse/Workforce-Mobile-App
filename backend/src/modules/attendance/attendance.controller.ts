import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../middleware/errorHandler';
import {
  AttendanceHistoryQuery,
  CheckInInput,
  CheckOutInput,
} from './attendance.schemas';
import * as attendanceService from './attendance.service';

export async function today(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      next(new AppError('Authentication required', 401));
      return;
    }

    const data = await attendanceService.getTodayAttendance(
      req.user.id,
      req.user.organizationId,
      req.user.timezone
    );
    res.status(200).json({ status: 'success', data });
  } catch (error) {
    next(error);
  }
}

export async function history(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      next(new AppError('Authentication required', 401));
      return;
    }

    const data = await attendanceService.getAttendanceHistory(
      req.user.organizationId,
      req.user.id,
      req.user.role,
      req.query as unknown as AttendanceHistoryQuery
    );
    res.status(200).json({ status: 'success', data });
  } catch (error) {
    next(error);
  }
}

export async function checkIn(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      next(new AppError('Authentication required', 401));
      return;
    }

    const session = await attendanceService.checkIn(
      req.user.id,
      req.user.organizationId,
      req.user.timezone,
      req.body as CheckInInput
    );
    res.status(201).json({ status: 'success', data: { session } });
  } catch (error) {
    next(error);
  }
}

export async function checkOut(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      next(new AppError('Authentication required', 401));
      return;
    }

    const session = await attendanceService.checkOut(
      req.user.id,
      req.user.organizationId,
      req.body as CheckOutInput
    );
    res.status(200).json({ status: 'success', data: { session } });
  } catch (error) {
    next(error);
  }
}
