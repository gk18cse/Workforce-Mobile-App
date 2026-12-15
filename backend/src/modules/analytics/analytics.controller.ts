import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../middleware/errorHandler';
import { AnalyticsReportsQuery } from './analytics.schemas';
import * as analyticsService from './analytics.service';

export async function dashboard(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      next(new AppError('Authentication required', 401));
      return;
    }

    const data = await analyticsService.getDashboardAnalytics(
      req.user.organizationId,
      req.user.id,
      req.user.role,
      req.user.timezone
    );
    res.status(200).json({ status: 'success', data });
  } catch (error) {
    next(error);
  }
}

export async function reports(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      next(new AppError('Authentication required', 401));
      return;
    }

    const data = await analyticsService.getAnalyticsReports(
      req.user.organizationId,
      req.query as unknown as AnalyticsReportsQuery
    );
    res.status(200).json({ status: 'success', data });
  } catch (error) {
    next(error);
  }
}
