import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../middleware/errorHandler';
import { ApprovalDecisionInput, ListApprovalsQuery } from './approvals.schemas';
import * as approvalsService from './approvals.service';

export async function list(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      next(new AppError('Authentication required', 401));
      return;
    }

    const result = await approvalsService.listApprovals(
      req.user.organizationId,
      req.query as unknown as ListApprovalsQuery
    );
    res.status(200).json({ status: 'success', data: result });
  } catch (error) {
    next(error);
  }
}

export async function decide(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      next(new AppError('Authentication required', 401));
      return;
    }

    const approval = await approvalsService.processApprovalDecision(
      req.params.id as string,
      req.user.organizationId,
      req.user.id,
      req.body as ApprovalDecisionInput,
      req.ip
    );
    res.status(200).json({ status: 'success', data: { approval } });
  } catch (error) {
    next(error);
  }
}
