import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../middleware/errorHandler';
import {
  CreateDepartmentInput,
  ListDepartmentsQuery,
  UpdateDepartmentInput,
} from './departments.schemas';
import * as departmentsService from './departments.service';

export async function list(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      next(new AppError('Authentication required', 401));
      return;
    }

    const result = await departmentsService.listDepartments(
      req.user.organizationId,
      req.query as unknown as ListDepartmentsQuery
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

    const department = await departmentsService.getDepartmentById(
      req.params.id as string,
      req.user.organizationId
    );
    res.status(200).json({ status: 'success', data: { department } });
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

    const department = await departmentsService.createDepartment(
      req.user.organizationId,
      req.body as CreateDepartmentInput
    );
    res.status(201).json({ status: 'success', data: { department } });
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

    const department = await departmentsService.updateDepartment(
      req.params.id as string,
      req.user.organizationId,
      req.body as UpdateDepartmentInput
    );
    res.status(200).json({ status: 'success', data: { department } });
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

    const result = await departmentsService.deleteDepartment(
      req.params.id as string,
      req.user.organizationId
    );
    res.status(200).json({ status: 'success', data: result });
  } catch (error) {
    next(error);
  }
}
