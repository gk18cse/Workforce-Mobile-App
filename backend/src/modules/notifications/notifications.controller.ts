import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../middleware/errorHandler';
import {
  ListNotificationsQuery,
  RegisterPushTokenInput,
  UnregisterPushTokenInput,
} from './notifications.schemas';
import * as notificationsService from './notifications.service';

export async function list(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      next(new AppError('Authentication required', 401));
      return;
    }

    const result = await notificationsService.listNotifications(
      req.user.id,
      req.user.organizationId,
      req.query as unknown as ListNotificationsQuery
    );
    res.status(200).json({ status: 'success', data: result });
  } catch (error) {
    next(error);
  }
}

export async function markRead(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      next(new AppError('Authentication required', 401));
      return;
    }

    const notification = await notificationsService.markNotificationRead(
      req.params.id as string,
      req.user.id,
      req.user.organizationId
    );
    res.status(200).json({ status: 'success', data: { notification } });
  } catch (error) {
    next(error);
  }
}

export async function markAllRead(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      next(new AppError('Authentication required', 401));
      return;
    }

    const result = await notificationsService.markAllNotificationsRead(
      req.user.id,
      req.user.organizationId
    );
    res.status(200).json({ status: 'success', data: result });
  } catch (error) {
    next(error);
  }
}

export async function registerPushToken(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      next(new AppError('Authentication required', 401));
      return;
    }

    const deviceToken = await notificationsService.registerPushToken(
      req.user.id,
      req.user.organizationId,
      req.body as RegisterPushTokenInput
    );
    res.status(201).json({ status: 'success', data: { deviceToken } });
  } catch (error) {
    next(error);
  }
}

export async function unregisterPushToken(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      next(new AppError('Authentication required', 401));
      return;
    }

    const body = req.body as UnregisterPushTokenInput;
    const result = await notificationsService.unregisterPushToken(
      req.user.id,
      req.user.organizationId,
      body.token
    );
    res.status(200).json({ status: 'success', data: result });
  } catch (error) {
    next(error);
  }
}
