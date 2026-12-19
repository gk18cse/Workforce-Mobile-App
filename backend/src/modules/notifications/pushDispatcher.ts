import { PushPlatform, PushStatus } from '@prisma/client';
import type { TokenMessage } from 'firebase-admin/messaging';
import { getFirebaseMessaging, type PushMessagingClient } from '../../config/firebase';
import { prisma } from '../../config/prisma';

const FCM_BATCH_LIMIT = 500;
const ANDROID_CHANNEL_ID = 'workforce_alerts';

const PERMANENT_INVALID_TOKEN_CODES = new Set([
  'registration-token-not-registered',
  'messaging/registration-token-not-registered',
  'invalid-registration-token',
  'messaging/invalid-registration-token',
  'installation-id-not-registered',
  'messaging/installation-id-not-registered',
]);

export interface PushDispatchSummary {
  sentCount: number;
  failedCount: number;
  skippedCount: number;
  removedTokenCount: number;
}

export interface PushDispatchDependencies {
  messagingClient?: PushMessagingClient | null;
}

interface DispatchEntry {
  notificationId: string;
  deviceTokenId: string;
  message: TokenMessage;
}

interface NotificationOutcome {
  successCount: number;
  failureCount: number;
  transportFailed: boolean;
}

function extractSafeErrorCode(error: unknown): string | null {
  if (!error || typeof error !== 'object') {
    return null;
  }

  const record = error as {
    code?: unknown;
    errorInfo?: { code?: unknown };
  };
  const rawCode =
    typeof record.code === 'string'
      ? record.code
      : typeof record.errorInfo?.code === 'string'
        ? record.errorInfo.code
        : null;

  if (!rawCode) {
    return null;
  }

  const trimmed = rawCode.trim();
  if (!/^[a-zA-Z0-9/_:-]{1,64}$/.test(trimmed)) {
    return null;
  }

  return trimmed;
}

function isPermanentInvalidTokenError(errorCode: string | null): boolean {
  if (!errorCode) {
    return false;
  }
  return PERMANENT_INVALID_TOKEN_CODES.has(errorCode);
}

function buildFcmMessage(
  notification: {
    id: string;
    type: string;
    title: string;
    message: string;
    entityType: string | null;
    entityId: string | null;
  },
  device: {
    token: string;
    platform: PushPlatform;
  }
): TokenMessage {
  const data: Record<string, string> = {
    notificationId: notification.id,
    type: notification.type,
    ...(notification.entityType ? { entityType: notification.entityType } : {}),
    ...(notification.entityId ? { entityId: notification.entityId } : {}),
  };

  const payload: TokenMessage = {
    token: device.token,
    notification: {
      title: notification.title,
      body: notification.message,
    },
    data,
  };

  if (device.platform === PushPlatform.ANDROID) {
    payload.android = {
      priority: 'high',
      notification: {
        channelId: ANDROID_CHANNEL_ID,
      },
    };
  }

  return payload;
}

export async function dispatchPendingPushNotifications(
  notificationIds: string[],
  deps: PushDispatchDependencies = {}
): Promise<PushDispatchSummary> {
  const uniqueIds = Array.from(new Set(notificationIds.filter(Boolean)));
  if (uniqueIds.length === 0) {
    return {
      sentCount: 0,
      failedCount: 0,
      skippedCount: 0,
      removedTokenCount: 0,
    };
  }

  const messagingClient =
    deps.messagingClient !== undefined ? deps.messagingClient : getFirebaseMessaging();

  if (!messagingClient) {
    const skipped = await prisma.notification.updateMany({
      where: {
        id: { in: uniqueIds },
        pushStatus: PushStatus.PENDING,
      },
      data: { pushStatus: PushStatus.SKIPPED },
    });

    return {
      sentCount: 0,
      failedCount: 0,
      skippedCount: skipped.count,
      removedTokenCount: 0,
    };
  }

  const pendingNotifications = await prisma.notification.findMany({
    where: {
      id: { in: uniqueIds },
      pushStatus: PushStatus.PENDING,
    },
    select: {
      id: true,
      organizationId: true,
      userId: true,
      type: true,
      title: true,
      message: true,
      entityType: true,
      entityId: true,
      user: {
        select: {
          isActive: true,
          preference: {
            select: {
              pushNotifications: true,
            },
          },
        },
      },
    },
  });

  if (pendingNotifications.length === 0) {
    return {
      sentCount: 0,
      failedCount: 0,
      skippedCount: 0,
      removedTokenCount: 0,
    };
  }

  const skippedIds: string[] = [];
  const eligibleNotifications: typeof pendingNotifications = [];
  const userScopes = new Map<string, { organizationId: string; userId: string }>();

  for (const notification of pendingNotifications) {
    const isUserActive = notification.user?.isActive ?? false;
    const pushEnabled = notification.user?.preference?.pushNotifications ?? true;

    if (!isUserActive || !pushEnabled) {
      skippedIds.push(notification.id);
      continue;
    }

    eligibleNotifications.push(notification);
    const scopeKey = `${notification.organizationId}:${notification.userId}`;
    if (!userScopes.has(scopeKey)) {
      userScopes.set(scopeKey, {
        organizationId: notification.organizationId,
        userId: notification.userId,
      });
    }
  }

  const tokensByScope = new Map<
    string,
    Array<{ id: string; platform: PushPlatform; token: string }>
  >();

  if (userScopes.size > 0) {
    const deviceTokens = await prisma.pushDeviceToken.findMany({
      where: {
        OR: Array.from(userScopes.values()),
      },
      select: {
        id: true,
        organizationId: true,
        userId: true,
        platform: true,
        token: true,
      },
    });

    for (const device of deviceTokens) {
      const scopeKey = `${device.organizationId}:${device.userId}`;
      const existing = tokensByScope.get(scopeKey) ?? [];
      existing.push({
        id: device.id,
        platform: device.platform,
        token: device.token,
      });
      tokensByScope.set(scopeKey, existing);
    }
  }

  const dispatchEntries: DispatchEntry[] = [];
  const outcomes = new Map<string, NotificationOutcome>();

  for (const notification of eligibleNotifications) {
    const scopeKey = `${notification.organizationId}:${notification.userId}`;
    const tokens = tokensByScope.get(scopeKey) ?? [];

    if (tokens.length === 0) {
      skippedIds.push(notification.id);
      continue;
    }

    outcomes.set(notification.id, {
      successCount: 0,
      failureCount: 0,
      transportFailed: false,
    });

    for (const device of tokens) {
      dispatchEntries.push({
        notificationId: notification.id,
        deviceTokenId: device.id,
        message: buildFcmMessage(notification, device),
      });
    }
  }

  const staleDeviceTokenIds = new Set<string>();

  for (let offset = 0; offset < dispatchEntries.length; offset += FCM_BATCH_LIMIT) {
    const chunk = dispatchEntries.slice(offset, offset + FCM_BATCH_LIMIT);
    try {
      const batchResponse = await messagingClient.sendEach(
        chunk.map((entry) => entry.message)
      );

      for (let i = 0; i < chunk.length; i += 1) {
        const entry = chunk[i];
        const response = batchResponse.responses[i];
        const outcome = outcomes.get(entry.notificationId);
        if (!outcome) {
          continue;
        }

        if (response?.success) {
          outcome.successCount += 1;
        } else {
          outcome.failureCount += 1;
          const code = extractSafeErrorCode(response?.error);
          if (isPermanentInvalidTokenError(code)) {
            staleDeviceTokenIds.add(entry.deviceTokenId);
          }
        }
      }
    } catch (error) {
      const code = extractSafeErrorCode(error) ?? 'batch-send-error';
      console.warn(`[PushDispatcher] FCM batch dispatch failed (${code}).`);
      for (const entry of chunk) {
        const outcome = outcomes.get(entry.notificationId);
        if (outcome) {
          outcome.transportFailed = true;
        }
      }
    }
  }

  const sentIds: string[] = [];
  const failedIds: string[] = [];

  for (const [notificationId, outcome] of outcomes.entries()) {
    if (outcome.successCount > 0) {
      sentIds.push(notificationId);
    } else if (outcome.failureCount > 0 || outcome.transportFailed) {
      failedIds.push(notificationId);
    }
  }

  let removedTokenCount = 0;
  if (staleDeviceTokenIds.size > 0) {
    const deleted = await prisma.pushDeviceToken.deleteMany({
      where: {
        id: { in: Array.from(staleDeviceTokenIds) },
      },
    });
    removedTokenCount = deleted.count;
  }

  let sentCount = 0;
  let failedCount = 0;
  let skippedCount = 0;

  if (skippedIds.length > 0) {
    const res = await prisma.notification.updateMany({
      where: {
        id: { in: skippedIds },
        pushStatus: PushStatus.PENDING,
      },
      data: { pushStatus: PushStatus.SKIPPED },
    });
    skippedCount = res.count;
  }

  if (sentIds.length > 0) {
    const res = await prisma.notification.updateMany({
      where: {
        id: { in: sentIds },
        pushStatus: PushStatus.PENDING,
      },
      data: { pushStatus: PushStatus.SENT },
    });
    sentCount = res.count;
  }

  if (failedIds.length > 0) {
    const res = await prisma.notification.updateMany({
      where: {
        id: { in: failedIds },
        pushStatus: PushStatus.PENDING,
      },
      data: { pushStatus: PushStatus.FAILED },
    });
    failedCount = res.count;
  }

  return {
    sentCount,
    failedCount,
    skippedCount,
    removedTokenCount,
  };
}
