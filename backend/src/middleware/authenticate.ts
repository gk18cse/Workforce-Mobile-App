import { NextFunction, Request, Response } from 'express';
import { prisma } from '../config/prisma';
import { verifyAccessToken } from '../utils/crypto';
import { AppError } from './errorHandler';

export async function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      next(new AppError('Authentication required', 401));
      return;
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      next(new AppError('Authentication required', 401));
      return;
    }

    let payload;
    try {
      payload = verifyAccessToken(token);
    } catch {
      next(new AppError('Invalid or expired access token', 401));
      return;
    }

    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        organizationId: true,
        departmentId: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        timezone: true,
        isActive: true,
        tokenVersion: true,
      },
    });

    if (!user) {
      next(new AppError('Invalid or expired access token', 401));
      return;
    }

    if (!user.isActive) {
      next(new AppError('Account is deactivated', 401));
      return;
    }

    if (user.tokenVersion !== payload.tokenVersion) {
      next(new AppError('Session has been invalidated', 401));
      return;
    }

    if (user.organizationId !== payload.orgId) {
      next(new AppError('Invalid token organization context', 401));
      return;
    }

    req.user = {
      id: user.id,
      organizationId: user.organizationId,
      departmentId: user.departmentId,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      role: user.role,
      timezone: user.timezone,
      tokenVersion: user.tokenVersion,
    };

    next();
  } catch (error) {
    next(error);
  }
}
