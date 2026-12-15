import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../middleware/errorHandler';
import {
  CreateProjectInput,
  ListProjectsQuery,
  UpdateProjectInput,
} from './projects.schemas';
import * as projectsService from './projects.service';

export async function list(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      next(new AppError('Authentication required', 401));
      return;
    }

    const result = await projectsService.listProjects(
      req.user.organizationId,
      req.query as unknown as ListProjectsQuery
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

    const project = await projectsService.getProjectById(
      req.params.id as string,
      req.user.organizationId
    );
    res.status(200).json({ status: 'success', data: { project } });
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

    const project = await projectsService.createProject(
      req.user.organizationId,
      req.body as CreateProjectInput
    );
    res.status(201).json({ status: 'success', data: { project } });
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

    const project = await projectsService.updateProject(
      req.params.id as string,
      req.user.organizationId,
      req.body as UpdateProjectInput
    );
    res.status(200).json({ status: 'success', data: { project } });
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

    const result = await projectsService.deleteProject(
      req.params.id as string,
      req.user.organizationId
    );
    res.status(200).json({ status: 'success', data: result });
  } catch (error) {
    next(error);
  }
}
