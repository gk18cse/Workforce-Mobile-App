import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../middleware/errorHandler';
import { CreateTaskInput, ListTasksQuery, UpdateTaskInput } from './tasks.schemas';
import * as tasksService from './tasks.service';

export async function list(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      next(new AppError('Authentication required', 401));
      return;
    }

    const result = await tasksService.listTasks(
      req.user.organizationId,
      req.user.id,
      req.user.role,
      req.query as unknown as ListTasksQuery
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

    const task = await tasksService.getTaskById(
      req.params.id as string,
      req.user.organizationId,
      req.user.id,
      req.user.role
    );
    res.status(200).json({ status: 'success', data: { task } });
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

    const task = await tasksService.createTask(
      req.user.organizationId,
      req.user.id,
      req.user.role,
      req.body as CreateTaskInput,
      req.ip
    );
    res.status(201).json({ status: 'success', data: { task } });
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

    const task = await tasksService.updateTask(
      req.params.id as string,
      req.user.organizationId,
      req.user.id,
      req.user.role,
      req.body as UpdateTaskInput,
      req.ip
    );
    res.status(200).json({ status: 'success', data: { task } });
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

    const result = await tasksService.deleteTask(
      req.params.id as string,
      req.user.organizationId
    );
    res.status(200).json({ status: 'success', data: result });
  } catch (error) {
    next(error);
  }
}

export async function uploadAttachment(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      next(new AppError('Authentication required', 401));
      return;
    }

    const attachment = await tasksService.addTaskAttachment(
      req.params.id as string,
      req.user.organizationId,
      req.user.id,
      req.user.role,
      req.file,
      req.ip
    );
    res.status(201).json({ status: 'success', data: { attachment } });
  } catch (error) {
    next(error);
  }
}

export async function downloadAttachment(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      next(new AppError('Authentication required', 401));
      return;
    }

    const file = await tasksService.getTaskAttachmentForDownload(
      req.params.id as string,
      req.params.attId as string,
      req.user.organizationId,
      req.user.id,
      req.user.role
    );

    const encodedName = encodeURIComponent(file.originalName);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodedName}`);
    res.status(200).send(file.buffer);
  } catch (error) {
    next(error);
  }
}
