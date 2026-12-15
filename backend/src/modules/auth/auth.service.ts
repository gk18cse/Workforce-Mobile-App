import crypto from 'node:crypto';
import { User, UserRole } from '@prisma/client';
import { getEnv } from '../../config/env';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/errorHandler';
import {
  generateOpaqueToken,
  hashPassword,
  hashToken,
  signAccessToken,
  verifyDummyPassword,
  verifyPassword,
} from '../../utils/crypto';
import { authMailer } from './auth.mailer';
import {
  AcceptInviteInput,
  ForgotPasswordInput,
  LoginInput,
  LogoutInput,
  RefreshInput,
  RegisterOrgInput,
  ResetPasswordInput,
} from './auth.schemas';

const PASSWORD_RESET_TTL_MINUTES = 30;

export interface PublicUser {
  id: string;
  organizationId: string;
  departmentId: string | null;
  email: string;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
  role: UserRole;
  timezone: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

function toPublicUser(user: User): PublicUser {
  return {
    id: user.id,
    organizationId: user.organizationId,
    departmentId: user.departmentId,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    avatarUrl: user.avatarUrl,
    role: user.role,
    timezone: user.timezone,
    isActive: user.isActive,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

function slugifyOrganizationName(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return base.length >= 2 ? base : 'organization';
}

function getRefreshExpiresAt(): Date {
  const env = getEnv();
  return new Date(Date.now() + env.JWT_REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000);
}

function issueAccessTokenForUser(user: Pick<User, 'id' | 'organizationId' | 'role' | 'tokenVersion'>): string {
  return signAccessToken({
    sub: user.id,
    orgId: user.organizationId,
    role: user.role,
    tokenVersion: user.tokenVersion,
  });
}

async function resolveUniqueOrgSlug(
  organizationName: string,
  explicitSlug?: string
): Promise<string> {
  if (explicitSlug) {
    const existing = await prisma.organization.findUnique({
      where: { slug: explicitSlug },
      select: { id: true },
    });
    if (existing) {
      throw new AppError('Organization slug is already taken', 409);
    }
    return explicitSlug;
  }

  const baseSlug = slugifyOrganizationName(organizationName);
  const existingBase = await prisma.organization.findUnique({
    where: { slug: baseSlug },
    select: { id: true },
  });
  if (!existingBase) {
    return baseSlug;
  }

  for (let attempt = 0; attempt < 5; attempt++) {
    const candidate = `${baseSlug}-${crypto.randomBytes(3).toString('hex')}`;
    const exists = await prisma.organization.findUnique({
      where: { slug: candidate },
      select: { id: true },
    });
    if (!exists) {
      return candidate;
    }
  }

  throw new AppError('Unable to allocate a unique organization slug. Please provide one.', 409);
}

export async function registerOrganization(input: RegisterOrgInput) {
  const existingEmail = await prisma.user.findUnique({
    where: { email: input.email },
    select: { id: true },
  });
  if (existingEmail) {
    throw new AppError('An account with this email already exists', 409);
  }

  const slug = await resolveUniqueOrgSlug(input.organizationName, input.organizationSlug);
  const passwordHash = await hashPassword(input.password);
  const rawRefreshToken = generateOpaqueToken(64);
  const refreshTokenHash = hashToken(rawRefreshToken);
  const familyId = crypto.randomUUID();
  const refreshExpiresAt = getRefreshExpiresAt();

  const { organization, user } = await prisma.$transaction(async (tx) => {
    const createdOrg = await tx.organization.create({
      data: {
        name: input.organizationName,
        slug,
        timezone: input.timezone,
      },
    });

    const createdUser = await tx.user.create({
      data: {
        organizationId: createdOrg.id,
        email: input.email,
        passwordHash,
        firstName: input.firstName,
        lastName: input.lastName,
        role: UserRole.ADMIN,
        timezone: input.timezone,
        isActive: true,
        tokenVersion: 0,
      },
    });

    await tx.userPreference.create({
      data: {
        userId: createdUser.id,
      },
    });

    await tx.refreshToken.create({
      data: {
        userId: createdUser.id,
        organizationId: createdOrg.id,
        tokenHash: refreshTokenHash,
        familyId,
        deviceInfo: input.deviceInfo ?? null,
        expiresAt: refreshExpiresAt,
      },
    });

    return { organization: createdOrg, user: createdUser };
  });

  const accessToken = issueAccessTokenForUser(user);

  return {
    organization: {
      id: organization.id,
      name: organization.name,
      slug: organization.slug,
      timezone: organization.timezone,
      logoUrl: organization.logoUrl,
      createdAt: organization.createdAt,
    },
    user: toPublicUser(user),
    accessToken,
    refreshToken: rawRefreshToken,
  };
}

export async function acceptInvitation(input: AcceptInviteInput) {
  const tokenHash = hashToken(input.token);
  const now = new Date();

  const invitation = await prisma.invitation.findUnique({
    where: { tokenHash },
    include: {
      organization: {
        select: { id: true, name: true, slug: true, timezone: true },
      },
    },
  });

  if (!invitation) {
    throw new AppError('Invalid or expired invitation token', 400);
  }

  if (invitation.acceptedAt !== null) {
    throw new AppError('Invitation has already been accepted', 409);
  }

  if (invitation.expiresAt <= now) {
    throw new AppError('Invitation has expired', 400);
  }

  const normalizedEmail = invitation.email.trim().toLowerCase();
  const existingUser = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    select: { id: true },
  });
  if (existingUser) {
    throw new AppError('An account with this email already exists', 409);
  }

  const passwordHash = await hashPassword(input.password);
  const rawRefreshToken = generateOpaqueToken(64);
  const refreshTokenHash = hashToken(rawRefreshToken);
  const familyId = crypto.randomUUID();
  const refreshExpiresAt = getRefreshExpiresAt();

  const user = await prisma.$transaction(async (tx) => {
    const claimed = await tx.invitation.updateMany({
      where: {
        id: invitation.id,
        acceptedAt: null,
        expiresAt: { gt: now },
      },
      data: { acceptedAt: now },
    });

    if (claimed.count !== 1) {
      throw new AppError('Invitation is no longer valid', 409);
    }

    const createdUser = await tx.user.create({
      data: {
        organizationId: invitation.organizationId,
        departmentId: invitation.departmentId,
        email: normalizedEmail,
        passwordHash,
        firstName: input.firstName,
        lastName: input.lastName,
        role: invitation.role,
        timezone: input.timezone ?? invitation.organization.timezone ?? 'UTC',
        isActive: true,
        tokenVersion: 0,
      },
    });

    await tx.userPreference.create({
      data: {
        userId: createdUser.id,
      },
    });

    await tx.refreshToken.create({
      data: {
        userId: createdUser.id,
        organizationId: invitation.organizationId,
        tokenHash: refreshTokenHash,
        familyId,
        deviceInfo: input.deviceInfo ?? null,
        expiresAt: refreshExpiresAt,
      },
    });

    return createdUser;
  });

  const accessToken = issueAccessTokenForUser(user);

  return {
    organization: invitation.organization,
    user: toPublicUser(user),
    accessToken,
    refreshToken: rawRefreshToken,
  };
}

export async function login(input: LoginInput) {
  const user = await prisma.user.findUnique({
    where: { email: input.email },
  });

  if (!user) {
    await verifyDummyPassword(input.password);
    throw new AppError('Invalid email or password', 401);
  }

  const passwordMatches = await verifyPassword(input.password, user.passwordHash);
  if (!passwordMatches) {
    throw new AppError('Invalid email or password', 401);
  }

  if (!user.isActive) {
    throw new AppError('Account is deactivated', 403);
  }

  const rawRefreshToken = generateOpaqueToken(64);
  const refreshTokenHash = hashToken(rawRefreshToken);
  const familyId = crypto.randomUUID();
  const refreshExpiresAt = getRefreshExpiresAt();

  await prisma.refreshToken.create({
    data: {
      userId: user.id,
      organizationId: user.organizationId,
      tokenHash: refreshTokenHash,
      familyId,
      deviceInfo: input.deviceInfo ?? null,
      expiresAt: refreshExpiresAt,
    },
  });

  const accessToken = issueAccessTokenForUser(user);

  return {
    user: toPublicUser(user),
    accessToken,
    refreshToken: rawRefreshToken,
  };
}

export async function refreshSession(input: RefreshInput) {
  const tokenHash = hashToken(input.refreshToken);
  const now = new Date();

  const existingToken = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    include: { user: true },
  });

  if (!existingToken) {
    throw new AppError('Invalid refresh token', 401);
  }

  if (existingToken.revokedAt !== null) {
    // Reuse detected: immediately revoke every token in the session family.
    await prisma.refreshToken.updateMany({
      where: {
        familyId: existingToken.familyId,
        revokedAt: null,
      },
      data: { revokedAt: now },
    });
    throw new AppError('Refresh token reuse detected. Session revoked.', 401);
  }

  if (existingToken.expiresAt <= now) {
    await prisma.refreshToken.updateMany({
      where: { id: existingToken.id, revokedAt: null },
      data: { revokedAt: now },
    });
    throw new AppError('Refresh token expired', 401);
  }

  if (!existingToken.user.isActive) {
    await prisma.refreshToken.updateMany({
      where: {
        familyId: existingToken.familyId,
        revokedAt: null,
      },
      data: { revokedAt: now },
    });
    throw new AppError('Account is deactivated', 401);
  }

  if (existingToken.organizationId !== existingToken.user.organizationId) {
    await prisma.refreshToken.updateMany({
      where: {
        familyId: existingToken.familyId,
        revokedAt: null,
      },
      data: { revokedAt: now },
    });
    throw new AppError('Invalid token organization context', 401);
  }

  const newRawRefreshToken = generateOpaqueToken(64);
  const newTokenHash = hashToken(newRawRefreshToken);
  const newExpiresAt = getRefreshExpiresAt();

  const rotationResult = await prisma.$transaction(async (tx) => {
    // Claim the existing token before creating its replacement so concurrent races never mint stray active tokens.
    const claimed = await tx.refreshToken.updateMany({
      where: {
        id: existingToken.id,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      data: {
        revokedAt: now,
      },
    });

    if (claimed.count !== 1) {
      // Concurrent rotation race detected: revoke the entire session family.
      await tx.refreshToken.updateMany({
        where: {
          familyId: existingToken.familyId,
          revokedAt: null,
        },
        data: { revokedAt: now },
      });
      return { reuseDetected: true as const };
    }

    const nextToken = await tx.refreshToken.create({
      data: {
        userId: existingToken.userId,
        organizationId: existingToken.user.organizationId,
        tokenHash: newTokenHash,
        familyId: existingToken.familyId,
        deviceInfo: input.deviceInfo ?? existingToken.deviceInfo,
        expiresAt: newExpiresAt,
      },
    });

    await tx.refreshToken.update({
      where: { id: existingToken.id },
      data: { replacedByTokenId: nextToken.id },
    });

    return { reuseDetected: false as const };
  });

  if (rotationResult.reuseDetected) {
    throw new AppError('Refresh token reuse detected. Session revoked.', 401);
  }

  const accessToken = issueAccessTokenForUser(existingToken.user);

  return {
    user: toPublicUser(existingToken.user),
    accessToken,
    refreshToken: newRawRefreshToken,
  };
}

export async function logout(input: LogoutInput): Promise<{ message: string }> {
  const tokenHash = hashToken(input.refreshToken);
  const existingToken = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    select: { id: true, familyId: true, userId: true, organizationId: true },
  });

  if (!existingToken) {
    throw new AppError('Invalid refresh token', 401);
  }

  await prisma.$transaction(async (tx) => {
    await tx.refreshToken.updateMany({
      where: {
        familyId: existingToken.familyId,
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });

    if (input.pushToken) {
      await tx.pushDeviceToken.deleteMany({
        where: {
          token: input.pushToken,
          userId: existingToken.userId,
          organizationId: existingToken.organizationId,
        },
      });
    }
  });

  return { message: 'Logged out successfully' };
}

export async function forgotPassword(input: ForgotPasswordInput): Promise<{ message: string }> {
  const user = await prisma.user.findUnique({
    where: { email: input.email },
    select: {
      id: true,
      email: true,
      firstName: true,
      isActive: true,
    },
  });

  if (user && user.isActive) {
    const rawResetToken = generateOpaqueToken(32);
    const tokenHash = hashToken(rawResetToken);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + PASSWORD_RESET_TTL_MINUTES * 60 * 1000);

    await prisma.$transaction(async (tx) => {
      await tx.passwordResetToken.updateMany({
        where: {
          userId: user.id,
          usedAt: null,
        },
        data: { usedAt: now },
      });

      await tx.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash,
          expiresAt,
        },
      });
    });

    await authMailer.sendPasswordReset({
      email: user.email,
      firstName: user.firstName,
      resetToken: rawResetToken,
      expiresAt,
    });
  }

  return {
    message: 'If an account with that email exists, a password reset link has been sent.',
  };
}

export async function resetPassword(input: ResetPasswordInput): Promise<{ message: string }> {
  const tokenHash = hashToken(input.token);
  const now = new Date();

  const resetRecord = await prisma.passwordResetToken.findUnique({
    where: { tokenHash },
    include: {
      user: {
        select: { id: true, isActive: true },
      },
    },
  });

  if (!resetRecord) {
    throw new AppError('Invalid or expired password reset token', 400);
  }

  if (resetRecord.usedAt !== null) {
    throw new AppError('Password reset token has already been used', 400);
  }

  if (resetRecord.expiresAt <= now) {
    throw new AppError('Password reset token has expired', 400);
  }

  if (!resetRecord.user.isActive) {
    throw new AppError('Account is deactivated', 403);
  }

  const newPasswordHash = await hashPassword(input.newPassword);

  await prisma.$transaction(async (tx) => {
    const claimed = await tx.passwordResetToken.updateMany({
      where: {
        id: resetRecord.id,
        usedAt: null,
        expiresAt: { gt: now },
      },
      data: { usedAt: now },
    });

    if (claimed.count !== 1) {
      throw new AppError('Invalid or expired password reset token', 400);
    }

    await tx.user.update({
      where: { id: resetRecord.userId },
      data: {
        passwordHash: newPasswordHash,
        tokenVersion: { increment: 1 },
      },
    });

    await tx.refreshToken.updateMany({
      where: {
        userId: resetRecord.userId,
        revokedAt: null,
      },
      data: { revokedAt: now },
    });
  });

  return {
    message: 'Password has been reset successfully. Please sign in again.',
  };
}

export async function getCurrentUserProfile(userId: string, organizationId: string) {
  const user = await prisma.user.findFirst({
    where: {
      id: userId,
      organizationId,
      isActive: true,
    },
    select: {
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
      organization: {
        select: {
          id: true,
          name: true,
          slug: true,
          timezone: true,
          logoUrl: true,
        },
      },
      department: {
        select: {
          id: true,
          name: true,
          code: true,
        },
      },
    },
  });

  if (!user) {
    throw new AppError('User not found', 404);
  }

  return user;
}
