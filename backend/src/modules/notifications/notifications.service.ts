import { NotificationType, Prisma, PushStatus } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/errorHandler';
import { getPaginationOffset } from '../../utils/schemas';
import { ListNotificationsQuery, RegisterPushTokenInput } from './notifications.schemas';

export interface CreateNotificationInput {
  organizationId: string;
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
  entityType?: string | null;
  entityId?: string | null;
}

export async function createNotificationsInTx(
  tx: Prisma.TransactionClient,
  inputs: CreateNotificationInput[]
): Promise<string[]> {
  if (inputs.length === 0) {
    return [];
  }

  const createdIds: string[] = [];
  for (const input of inputs) {
    const created = await tx.notification.create({
      data: {
        organizationId: input.organizationId,
        userId: input.userId,
        type: input.type,
        title: input.title,
        message: input.message,
        entityType: input.entityType ?? null,
        entityId: input.entityId ?? null,
        pushStatus: PushStatus.PENDING,
      },
      select: { id: true },
    });
    createdIds.push(created.id);
  }

  return createdIds;
}

export function triggerPushDispatch(notificationIds: string[]): void {
  if (notificationIds.length === 0) {
    return;
  }

  // FCM push dispatcher runs asynchronously after business transaction commit.
  // Until firebase-admin credentials are configured in deployment, mark SKIPPED without failing business flows.
  void prisma.notification
    .updateMany({
      where: {
        id: { in: notificationIds },
        pushStatus: PushStatus.PENDING,
      },
      data: { pushStatus: PushStatus.SKIPPED },
    })
    .catch((err) => {
      console.error('[PushDispatcher] Failed to update pushStatus:', err);
    });
}

export async function listNotifications(
  userId: string,
  organizationId: string,
  query: ListNotificationsQuery
) {
  const { skip, take } = getPaginationOffset(query.page, query.limit);
  const where: Prisma.NotificationWhereInput = {
    organizationId,
    userId,
    ...(query.isRead !== undefined ? { isRead: query.isRead === 'true' } : {}),
  };

  const [items, total, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip,
      take,
    }),
    prisma.notification.count({ where }),
    prisma.notification.count({
      where: {
        organizationId,
        userId,
        isRead: false,
      },
    }),
  ]);

  return {
    items,
    unreadCount,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit) || 1,
    },
  };
}

export async function markNotificationRead(
  notificationId: string,
  userId: string,
  organizationId: string
) {
  const now = new Date();
  const updated = await prisma.notification.updateMany({
    where: {
      id: notificationId,
      userId,
      organizationId,
    },
    data: {
      isRead: true,
      readAt: now,
    },
  });

  if (updated.count === 0) {
    throw new AppError('Notification not found', 404);
  }

  const notification = await prisma.notification.findFirst({
    where: {
      id: notificationId,
      userId,
      organizationId,
    },
  });

  return notification;
}

export async function markAllNotificationsRead(userId: string, organizationId: string) {
  const result = await prisma.notification.updateMany({
    where: {
      organizationId,
      userId,
      isRead: false,
    },
    data: {
      isRead: true,
      readAt: new Date(),
    },
  });

  return { updatedCount: result.count };
}

export async function registerPushToken(
  userId: string,
  organizationId: string,
  input: RegisterPushTokenInput
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.pushDeviceToken.findUnique({
      where: { token: input.token },
      select: { id: true, userId: true, organizationId: true },
    });

    if (
      existing &&
      (existing.userId !== userId || existing.organizationId !== organizationId)
    ) {
      throw new AppError(
        'Push device token is already registered to another user',
        409
      );
    }

    if (existing) {
      return tx.pushDeviceToken.update({
        where: { id: existing.id },
        data: { platform: input.platform },
        select: {
          id: true,
          platform: true,
          createdAt: true,
          updatedAt: true,
        },
      });
    }

    return tx.pushDeviceToken.create({
      data: {
        userId,
        organizationId,
        platform: input.platform,
        token: input.token,
      },
      select: {
        id: true,
        platform: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  });
}

export async function unregisterPushToken(
  userId: string,
  organizationId: string,
  token: string
) {
  const deleted = await prisma.pushDeviceToken.deleteMany({
    where: {
      token,
      userId,
      organizationId,
    },
  });

  return { removed: deleted.count > 0 };
}
