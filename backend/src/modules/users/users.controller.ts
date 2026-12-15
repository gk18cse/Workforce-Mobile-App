import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../middleware/errorHandler';
import {
  InviteUserInput,
  ListUsersQuery,
  UpdateUserInput,
  UpdateUserStatusInput,
} from './users.schemas';
import * as usersService from './users.service';

export async function list(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      next(new AppError('Authentication required', 401));
      return;
    }

    const result = await usersService.listUsers(
      req.user.organizationId,
      req.query as unknown as ListUsersQuery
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

    const user = await usersService.getUserById(
      req.params.id as string,
      req.user.organizationId
    );
    res.status(200).json({ status: 'success', data: { user } });
  } catch (error) {
    next(error);
  }
}

export async function invite(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      next(new AppError('Authentication required', 401));
      return;
    }

    const invitation = await usersService.inviteUser(
      req.user.organizationId,
      req.user.id,
      req.body as InviteUserInput,
      req.ip
    );
    res.status(201).json({ status: 'success', data: { invitation } });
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

    const user = await usersService.updateUser(
      req.params.id as string,
      req.user.organizationId,
      req.user.id,
      req.body as UpdateUserInput,
      req.ip
    );
    res.status(200).json({ status: 'success', data: { user } });
  } catch (error) {
    next(error);
  }
}

export async function updateStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      next(new AppError('Authentication required', 401));
      return;
    }

    const user = await usersService.updateUserStatus(
      req.params.id as string,
      req.user.organizationId,
      req.user.id,
      req.body as UpdateUserStatusInput,
      req.ip
    );
    res.status(200).json({ status: 'success', data: { user } });
  } catch (error) {
    next(error);
  }
}
