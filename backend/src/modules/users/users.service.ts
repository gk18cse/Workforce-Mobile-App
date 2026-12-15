import { AuditAction, Prisma, UserRole } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/errorHandler';
import { recordAuditLog } from '../../utils/auditLogger';
import { generateOpaqueToken, hashToken } from '../../utils/crypto';
import { getPaginationOffset } from '../../utils/schemas';
import { authMailer } from '../auth/auth.mailer';
import {
  InviteUserInput,
  ListUsersQuery,
  UpdateUserInput,
  UpdateUserStatusInput,
} from './users.schemas';

const INVITE_TTL_HOURS = 48;

const safeUserSelect = {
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
  department: {
    select: {
      id: true,
      name: true,
      code: true,
    },
  },
} satisfies Prisma.UserSelect;

async function assertDepartmentInOrg(departmentId: string, organizationId: string): Promise<void> {
  const dept = await prisma.department.findFirst({
    where: { id: departmentId, organizationId },
    select: { id: true },
  });
  if (!dept) {
    throw new AppError('Department not found in organization', 404);
  }
}

export async function listUsers(organizationId: string, query: ListUsersQuery) {
  const { skip, take } = getPaginationOffset(query.page, query.limit);

  const andFilters: Prisma.UserWhereInput[] = [{ organizationId }];
  if (query.role) {
    andFilters.push({ role: query.role });
  }
  if (query.departmentId) {
    andFilters.push({ departmentId: query.departmentId });
  }
  if (query.isActive !== undefined) {
    andFilters.push({ isActive: query.isActive === 'true' });
  }
  if (query.search) {
    andFilters.push({
      OR: [
        { firstName: { contains: query.search } },
        { lastName: { contains: query.search } },
        { email: { contains: query.search } },
      ],
    });
  }

  const where: Prisma.UserWhereInput = { AND: andFilters };

  const [items, total] = await Promise.all([
    prisma.user.findMany({
      where,
      select: safeUserSelect,
      orderBy: [{ createdAt: 'desc' }],
      skip,
      take,
    }),
    prisma.user.count({ where }),
  ]);

  return {
    items,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit) || 1,
    },
  };
}

export async function getUserById(userId: string, organizationId: string) {
  const user = await prisma.user.findFirst({
    where: { id: userId, organizationId },
    select: safeUserSelect,
  });

  if (!user) {
    throw new AppError('User not found', 404);
  }

  return user;
}

export async function inviteUser(
  organizationId: string,
  invitedById: string,
  input: InviteUserInput,
  ipAddress?: string
) {
  const existingUser = await prisma.user.findUnique({
    where: { email: input.email },
    select: { id: true },
  });
  if (existingUser) {
    throw new AppError('An account with this email already exists', 409);
  }

  if (input.departmentId) {
    await assertDepartmentInOrg(input.departmentId, organizationId);
  }

  const organization = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { id: true, name: true },
  });
  if (!organization) {
    throw new AppError('Organization not found', 404);
  }

  const rawInviteToken = generateOpaqueToken(32);
  const tokenHash = hashToken(rawInviteToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + INVITE_TTL_HOURS * 60 * 60 * 1000);

  const invitation = await prisma.$transaction(async (tx) => {
    await tx.invitation.deleteMany({
      where: {
        organizationId,
        email: input.email,
        acceptedAt: null,
      },
    });

    const created = await tx.invitation.create({
      data: {
        organizationId,
        departmentId: input.departmentId ?? null,
        invitedById,
        email: input.email,
        role: input.role,
        tokenHash,
        expiresAt,
      },
      select: {
        id: true,
        organizationId: true,
        departmentId: true,
        email: true,
        role: true,
        expiresAt: true,
        createdAt: true,
      },
    });

    await recordAuditLog(tx, {
      organizationId,
      actorId: invitedById,
      entityType: 'Invitation',
      entityId: created.id,
      action: AuditAction.USER_INVITED,
      newState: { email: created.email, role: created.role, departmentId: created.departmentId },
      ipAddress,
    });

    return created;
  });

  await authMailer.sendInvitation({
    email: invitation.email,
    organizationName: organization.name,
    role: invitation.role,
    inviteToken: rawInviteToken,
    expiresAt: invitation.expiresAt,
  });

  return invitation;
}

export async function updateUser(
  targetUserId: string,
  organizationId: string,
  actorId: string,
  input: UpdateUserInput,
  ipAddress?: string
) {
  const existing = await prisma.user.findFirst({
    where: { id: targetUserId, organizationId },
    select: {
      id: true,
      role: true,
      departmentId: true,
      firstName: true,
      lastName: true,
      timezone: true,
      isActive: true,
    },
  });

  if (!existing) {
    throw new AppError('User not found', 404);
  }

  if (input.departmentId) {
    await assertDepartmentInOrg(input.departmentId, organizationId);
  }

  const roleChanged = input.role !== undefined && input.role !== existing.role;
  if (roleChanged && existing.role === UserRole.ADMIN && input.role !== UserRole.ADMIN) {
    const otherActiveAdmins = await prisma.user.count({
      where: {
        organizationId,
        role: UserRole.ADMIN,
        isActive: true,
        id: { not: targetUserId },
      },
    });
    if (otherActiveAdmins === 0) {
      throw new AppError('Organization must retain at least one active ADMIN', 400);
    }
  }

  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    const user = await tx.user.update({
      where: { id: targetUserId },
      data: {
        ...(input.firstName !== undefined ? { firstName: input.firstName } : {}),
        ...(input.lastName !== undefined ? { lastName: input.lastName } : {}),
        ...(input.role !== undefined ? { role: input.role } : {}),
        ...(input.departmentId !== undefined ? { departmentId: input.departmentId } : {}),
        ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
        ...(roleChanged ? { tokenVersion: { increment: 1 } } : {}),
      },
      select: safeUserSelect,
    });

    if (roleChanged) {
      await tx.refreshToken.updateMany({
        where: { userId: targetUserId, organizationId, revokedAt: null },
        data: { revokedAt: now },
      });
    }

    await recordAuditLog(tx, {
      organizationId,
      actorId,
      entityType: 'User',
      entityId: targetUserId,
      action: roleChanged ? AuditAction.USER_ROLE_CHANGED : AuditAction.DETAILS_UPDATED,
      previousState: {
        role: existing.role,
        departmentId: existing.departmentId,
        firstName: existing.firstName,
        lastName: existing.lastName,
        timezone: existing.timezone,
      },
      newState: {
        role: user.role,
        departmentId: user.departmentId,
        firstName: user.firstName,
        lastName: user.lastName,
        timezone: user.timezone,
      },
      ipAddress,
    });

    return user;
  });

  return updated;
}

export async function updateUserStatus(
  targetUserId: string,
  organizationId: string,
  actorId: string,
  input: UpdateUserStatusInput,
  ipAddress?: string
) {
  if (targetUserId === actorId && !input.isActive) {
    throw new AppError('Administrators cannot deactivate their own account', 400);
  }

  const existing = await prisma.user.findFirst({
    where: { id: targetUserId, organizationId },
    select: { id: true, isActive: true, role: true },
  });
  if (!existing) {
    throw new AppError('User not found', 404);
  }

  if (!input.isActive && existing.role === UserRole.ADMIN) {
    const otherActiveAdmins = await prisma.user.count({
      where: {
        organizationId,
        role: UserRole.ADMIN,
        isActive: true,
        id: { not: targetUserId },
      },
    });
    if (otherActiveAdmins === 0) {
      throw new AppError('Organization must retain at least one active ADMIN', 400);
    }
  }

  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    const user = await tx.user.update({
      where: { id: targetUserId },
      data: {
        isActive: input.isActive,
        ...(!input.isActive ? { tokenVersion: { increment: 1 } } : {}),
      },
      select: safeUserSelect,
    });

    if (!input.isActive) {
      await tx.refreshToken.updateMany({
        where: { userId: targetUserId, organizationId, revokedAt: null },
        data: { revokedAt: now },
      });

      await tx.pushDeviceToken.deleteMany({
        where: { userId: targetUserId, organizationId },
      });
    }

    await recordAuditLog(tx, {
      organizationId,
      actorId,
      entityType: 'User',
      entityId: targetUserId,
      action: !input.isActive ? AuditAction.USER_DEACTIVATED : AuditAction.DETAILS_UPDATED,
      previousState: { isActive: existing.isActive },
      newState: { isActive: user.isActive },
      ipAddress,
    });

    return user;
  });

  return updated;
}
