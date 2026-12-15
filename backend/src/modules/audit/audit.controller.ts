import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../middleware/errorHandler';
import { ListAuditLogsQuery } from './audit.schemas';
import * as auditService from './audit.service';

export async function list(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      next(new AppError('Authentication required', 401));
      return;
    }

    const data = await auditService.listAuditLogs(
      req.user.organizationId,
      req.user.id,
      req.user.role,
      req.query as unknown as ListAuditLogsQuery
    );
    res.status(200).json({ status: 'success', data });
  } catch (error) {
    next(error);
  }
}
