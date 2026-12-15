import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../middleware/errorHandler';
import { CreateIssueInput, ListIssuesQuery, ResolveIssueInput } from './issues.schemas';
import * as issuesService from './issues.service';

export async function list(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      next(new AppError('Authentication required', 401));
      return;
    }

    const result = await issuesService.listIssues(
      req.user.organizationId,
      req.user.id,
      req.user.role,
      req.query as unknown as ListIssuesQuery
    );
    res.status(200).json({ status: 'success', data: result });
  } catch (error) {
    next(error);
  }
}

export async function createForTask(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      next(new AppError('Authentication required', 401));
      return;
    }

    const issue = await issuesService.reportIssue(
      req.params.taskId as string,
      req.user.organizationId,
      req.user.id,
      req.user.role,
      req.body as CreateIssueInput,
      req.ip
    );
    res.status(201).json({ status: 'success', data: { issue } });
  } catch (error) {
    next(error);
  }
}

export async function resolve(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      next(new AppError('Authentication required', 401));
      return;
    }

    const issue = await issuesService.resolveIssue(
      req.params.id as string,
      req.user.organizationId,
      req.user.id,
      req.body as ResolveIssueInput,
      req.ip
    );
    res.status(200).json({ status: 'success', data: { issue } });
  } catch (error) {
    next(error);
  }
}
