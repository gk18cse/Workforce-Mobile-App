import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../middleware/errorHandler';
import { CalendarEventsQuery } from './calendar.schemas';
import * as calendarService from './calendar.service';

export async function events(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      next(new AppError('Authentication required', 401));
      return;
    }

    const data = await calendarService.listCalendarEvents(
      req.user.organizationId,
      req.user.id,
      req.user.role,
      req.query as unknown as CalendarEventsQuery
    );
    res.status(200).json({ status: 'success', data });
  } catch (error) {
    next(error);
  }
}
