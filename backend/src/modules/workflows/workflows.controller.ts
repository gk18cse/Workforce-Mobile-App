import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../middleware/errorHandler';
import {
  CreateWorkflowInput,
  ListWorkflowsQuery,
  ReorderStagesInput,
  UpdateWorkflowInput,
} from './workflows.schemas';
import * as workflowsService from './workflows.service';

export async function list(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      next(new AppError('Authentication required', 401));
      return;
    }

    const result = await workflowsService.listWorkflows(
      req.user.organizationId,
      req.query as unknown as ListWorkflowsQuery
    );
    res.status(200).json({ status: 'success', data: result });
  } catch (error) {
    next(error);
  }
}

export async function getById(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      next(new AppError('Authentication required', 401));
      return;
    }

    const workflow = await workflowsService.getWorkflowById(
      req.params.id as string,
      req.user.organizationId
    );
    res.status(200).json({ status: 'success', data: { workflow } });
  } catch (error) {
    next(error);
  }
}

export async function create(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      next(new AppError('Authentication required', 401));
      return;
    }

    const workflow = await workflowsService.createWorkflow(
      req.user.organizationId,
      req.body as CreateWorkflowInput
    );
    res.status(201).json({ status: 'success', data: { workflow } });
  } catch (error) {
    next(error);
  }
}

export async function update(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      next(new AppError('Authentication required', 401));
      return;
    }

    const workflow = await workflowsService.updateWorkflow(
      req.params.id as string,
      req.user.organizationId,
      req.body as UpdateWorkflowInput
    );
    res.status(200).json({ status: 'success', data: { workflow } });
  } catch (error) {
    next(error);
  }
}

export async function reorderStages(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      next(new AppError('Authentication required', 401));
      return;
    }

    const workflow = await workflowsService.reorderWorkflowStages(
      req.params.id as string,
      req.user.organizationId,
      req.body as ReorderStagesInput
    );
    res.status(200).json({ status: 'success', data: { workflow } });
  } catch (error) {
    next(error);
  }
}

export async function remove(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      next(new AppError('Authentication required', 401));
      return;
    }

    const result = await workflowsService.deleteWorkflow(
      req.params.id as string,
      req.user.organizationId
    );
    res.status(200).json({ status: 'success', data: result });
  } catch (error) {
    next(error);
  }
}
