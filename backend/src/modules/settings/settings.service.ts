import { AuditAction } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/errorHandler';
import { recordAuditLog } from '../../utils/auditLogger';
import { hashPassword, verifyPassword } from '../../utils/crypto';
import {
  ChangePasswordInput,
  UpdateOrganizationInput,
  UpdateProfileInput,
} from './settings.schemas';

const profileSelect = {
  id: true,
  organizationId: true,
  departmentId: true,
  email: true,
  firstName: true,
  lastName: true,
  avatarUrl: true,
  role: true,
  timezone: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  preference: true,
} as const;

export async function getProfile(userId: string, organizationId: string) {
  const user = await prisma.user.findFirst({
    where: { id: userId, organizationId, isActive: true },
    select: profileSelect,
  });

  if (!user) {
    throw new AppError('User not found', 404);
  }

  return user;
}

export async function updateProfile(
  userId: string,
  organizationId: string,
  input: UpdateProfileInput
) {
  const existing = await prisma.user.findFirst({
    where: { id: userId, organizationId, isActive: true },
    select: { id: true },
  });
  if (!existing) {
    throw new AppError('User not found', 404);
  }

  const updated = await prisma.$transaction(async (tx) => {
    const hasUserFields =
      input.firstName !== undefined ||
      input.lastName !== undefined ||
      input.timezone !== undefined ||
      input.avatarUrl !== undefined;

    if (hasUserFields) {
      await tx.user.update({
        where: { id: userId },
        data: {
          ...(input.firstName !== undefined ? { firstName: input.firstName } : {}),
          ...(input.lastName !== undefined ? { lastName: input.lastName } : {}),
          ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
          ...(input.avatarUrl !== undefined ? { avatarUrl: input.avatarUrl } : {}),
        },
      });
    }

    if (input.preferences) {
      await tx.userPreference.upsert({
        where: { userId },
        update: {
          ...(input.preferences.emailNotifications !== undefined
            ? { emailNotifications: input.preferences.emailNotifications }
            : {}),
          ...(input.preferences.pushNotifications !== undefined
            ? { pushNotifications: input.preferences.pushNotifications }
            : {}),
          ...(input.preferences.theme !== undefined
            ? { theme: input.preferences.theme }
            : {}),
        },
        create: {
          userId,
          emailNotifications: input.preferences.emailNotifications ?? true,
          pushNotifications: input.preferences.pushNotifications ?? true,
          theme: input.preferences.theme ?? 'system',
        },
      });
    }

    return tx.user.findFirst({
      where: { id: userId, organizationId },
      select: profileSelect,
    });
  });

  return updated;
}

export async function changePassword(
  userId: string,
  organizationId: string,
  input: ChangePasswordInput
) {
  const user = await prisma.user.findFirst({
    where: { id: userId, organizationId, isActive: true },
    select: { id: true, passwordHash: true },
  });

  if (!user) {
    throw new AppError('User not found', 404);
  }

  const valid = await verifyPassword(input.currentPassword, user.passwordHash);
  if (!valid) {
    throw new AppError('Current password is incorrect', 401);
  }

  const newPasswordHash = await hashPassword(input.newPassword);
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: userId },
      data: {
        passwordHash: newPasswordHash,
        tokenVersion: { increment: 1 },
      },
    });

    await tx.refreshToken.updateMany({
      where: { userId, organizationId, revokedAt: null },
      data: { revokedAt: now },
    });
  });

  return { message: 'Password updated successfully. Please sign in again.' };
}

export async function getOrganizationSettings(organizationId: string) {
  const organization = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: {
      id: true,
      name: true,
      slug: true,
      timezone: true,
      logoUrl: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  if (!organization) {
    throw new AppError('Organization not found', 404);
  }

  return organization;
}

export async function updateOrganizationSettings(
  organizationId: string,
  actorId: string,
  input: UpdateOrganizationInput,
  ipAddress?: string
) {
  const existing = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { id: true, name: true, timezone: true, logoUrl: true },
  });
  if (!existing) {
    throw new AppError('Organization not found', 404);
  }

  const updated = await prisma.$transaction(async (tx) => {
    const org = await tx.organization.update({
      where: { id: organizationId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
        ...(input.logoUrl !== undefined ? { logoUrl: input.logoUrl } : {}),
      },
      select: {
        id: true,
        name: true,
        slug: true,
        timezone: true,
        logoUrl: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    await recordAuditLog(tx, {
      organizationId,
      actorId,
      entityType: 'Organization',
      entityId: organizationId,
      action: AuditAction.ORG_SETTINGS_UPDATED,
      previousState: { name: existing.name, timezone: existing.timezone, logoUrl: existing.logoUrl },
      newState: { name: org.name, timezone: org.timezone, logoUrl: org.logoUrl },
      ipAddress,
    });

    return org;
  });

  return updated;
}
