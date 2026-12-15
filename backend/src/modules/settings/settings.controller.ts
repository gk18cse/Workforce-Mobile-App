import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../middleware/errorHandler';
import {
  ChangePasswordInput,
  UpdateOrganizationInput,
  UpdateProfileInput,
} from './settings.schemas';
import * as settingsService from './settings.service';

export async function getProfile(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      next(new AppError('Authentication required', 401));
      return;
    }

    const profile = await settingsService.getProfile(req.user.id, req.user.organizationId);
    res.status(200).json({ status: 'success', data: { profile } });
  } catch (error) {
    next(error);
  }
}

export async function updateProfile(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      next(new AppError('Authentication required', 401));
      return;
    }

    const profile = await settingsService.updateProfile(
      req.user.id,
      req.user.organizationId,
      req.body as UpdateProfileInput
    );
    res.status(200).json({ status: 'success', data: { profile } });
  } catch (error) {
    next(error);
  }
}

export async function changePassword(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      next(new AppError('Authentication required', 401));
      return;
    }

    const result = await settingsService.changePassword(
      req.user.id,
      req.user.organizationId,
      req.body as ChangePasswordInput
    );
    res.status(200).json({ status: 'success', data: result });
  } catch (error) {
    next(error);
  }
}

export async function getOrg(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      next(new AppError('Authentication required', 401));
      return;
    }

    const organization = await settingsService.getOrganizationSettings(req.user.organizationId);
    res.status(200).json({ status: 'success', data: { organization } });
  } catch (error) {
    next(error);
  }
}

export async function updateOrg(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      next(new AppError('Authentication required', 401));
      return;
    }

    const organization = await settingsService.updateOrganizationSettings(
      req.user.organizationId,
      req.user.id,
      req.body as UpdateOrganizationInput,
      req.ip
    );
    res.status(200).json({ status: 'success', data: { organization } });
  } catch (error) {
    next(error);
  }
}
