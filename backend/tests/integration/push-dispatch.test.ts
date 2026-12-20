import 'dotenv/config';
import crypto from 'node:crypto';
import request from 'supertest';
import {
  NotificationType,
  PushPlatform,
  PushStatus,
} from '@prisma/client';
import type { BatchResponse, TokenMessage } from 'firebase-admin/messaging';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app';
import {
  getFirebaseMessaging,
  isFirebaseConfigured,
  resetFirebaseClientForTests,
  type PushMessagingClient,
} from '../../src/config/firebase';
import { prisma } from '../../src/config/prisma';
import { createNotificationsInTx } from '../../src/modules/notifications/notifications.service';
import { dispatchPendingPushNotifications } from '../../src/modules/notifications/pushDispatcher';

/**
 * NOTE ON TEST BOUNDARY:
 * These tests run against the real MySQL database via Prisma for Notification,
 * PushDeviceToken, and UserPreference persistence, while injecting a mocked
 * `PushMessagingClient` (`sendEach`) instead of calling Google's live FCM servers.
 * Real Firebase end-to-end device delivery still requires valid Firebase project
 * credentials in deployment.
 */

const createdOrgIds: string[] = [];

function uniqueTag(): string {
  return crypto.randomBytes(5).toString('hex');
}

describe('Phase 10 Step 4 — Backend FCM Push Dispatch (Mocked FCM Transport + Real MySQL)', () => {
  afterEach(async () => {
    vi.restoreAllMocks();
    await resetFirebaseClientForTests();
  });

  afterAll(async () => {
    if (createdOrgIds.length > 0) {
      await prisma.organization.deleteMany({
        where: { id: { in: createdOrgIds } },
      });
    }
    await prisma.$disconnect();
  });

  it('marks notifications SKIPPED when Firebase credentials are unavailable and never leaks secrets', async () => {
    const app = createApp();
    const tag = uniqueTag();

    const regRes = await request(app).post('/api/v1/auth/register-org').send({
      organizationName: `PushNoCreds-${tag}`,
      email: `admin-nocreds-${tag}@example.com`,
      password: 'StrongPassword#123',
      firstName: 'Admin',
      lastName: 'NoCreds',
    });
    expect(regRes.status).toBe(201);
    const orgId = regRes.body.data.organization.id as string;
    const userId = regRes.body.data.user.id as string;
    const accessToken = regRes.body.data.accessToken as string;
    createdOrgIds.push(orgId);

    const deviceToken = `fcm-nocreds-${tag}-0123456789`;
    const tokenRes = await request(app)
      .post('/api/v1/notifications/push-token')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ platform: PushPlatform.ANDROID, token: deviceToken });
    expect(tokenRes.status).toBe(201);

    // Check unconfigured env detection and ensure invalid JSON warning never echoes raw secret input
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const fakeSecretSnippet = 'PRIVATE_KEY_DO_NOT_LOG_SECRET';

    expect(isFirebaseConfigured({} as NodeJS.ProcessEnv)).toBe(false);
    expect(getFirebaseMessaging({} as NodeJS.ProcessEnv)).toBeNull();
    expect(
      getFirebaseMessaging({
        FIREBASE_SERVICE_ACCOUNT_JSON: `{"private_key":"${fakeSecretSnippet}"`,
      } as NodeJS.ProcessEnv)
    ).toBeNull();

    const loggedText = [
      ...warnSpy.mock.calls.flat().map(String),
      ...errSpy.mock.calls.flat().map(String),
    ].join(' ');
    expect(loggedText).not.toContain(fakeSecretSnippet);

    const notificationIds = await prisma.$transaction((tx) =>
      createNotificationsInTx(tx, [
        {
          organizationId: orgId,
          userId,
          type: NotificationType.TASK_ASSIGNED,
          title: 'Task Assigned',
          message: 'Verify unconfigured Firebase skip',
          entityType: 'Task',
          entityId: crypto.randomUUID(),
        },
      ])
    );

    const summary = await dispatchPendingPushNotifications(notificationIds, {
      messagingClient: null,
    });
    expect(summary).toEqual({
      sentCount: 0,
      failedCount: 0,
      skippedCount: 1,
      removedTokenCount: 0,
    });

    const dbNotification = await prisma.notification.findUnique({
      where: { id: notificationIds[0] },
    });
    expect(dbNotification?.pushStatus).toBe(PushStatus.SKIPPED);

    const persistedToken = await prisma.pushDeviceToken.findUnique({
      where: { token: deviceToken },
    });
    expect(persistedToken).not.toBeNull();
  }, 15000);

  it('respects UserPreference.pushNotifications = false by marking SKIPPED without sending to FCM', async () => {
    const app = createApp();
    const tag = uniqueTag();

    const regRes = await request(app).post('/api/v1/auth/register-org').send({
      organizationName: `PushOptOut-${tag}`,
      email: `admin-optout-${tag}@example.com`,
      password: 'StrongPassword#123',
      firstName: 'Admin',
      lastName: 'OptOut',
    });
    expect(regRes.status).toBe(201);
    const orgId = regRes.body.data.organization.id as string;
    const userId = regRes.body.data.user.id as string;
    const accessToken = regRes.body.data.accessToken as string;
    createdOrgIds.push(orgId);

    const deviceToken = `fcm-optout-${tag}-0123456789`;
    expect(
      (
        await request(app)
          .post('/api/v1/notifications/push-token')
          .set('Authorization', `Bearer ${accessToken}`)
          .send({ platform: PushPlatform.ANDROID, token: deviceToken })
      ).status
    ).toBe(201);

    const prefRes = await request(app)
      .put('/api/v1/settings/profile')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ preferences: { pushNotifications: false } });
    expect(prefRes.status).toBe(200);

    const sendEachMock = vi.fn<PushMessagingClient['sendEach']>();
    const notificationIds = await prisma.$transaction((tx) =>
      createNotificationsInTx(tx, [
        {
          organizationId: orgId,
          userId,
          type: NotificationType.APPROVAL_REQUESTED,
          title: 'Approval Requested',
          message: 'Should be skipped because user opted out',
          entityType: 'Approval',
          entityId: crypto.randomUUID(),
        },
      ])
    );

    const summary = await dispatchPendingPushNotifications(notificationIds, {
      messagingClient: { sendEach: sendEachMock },
    });

    expect(sendEachMock).not.toHaveBeenCalled();
    expect(summary).toEqual({
      sentCount: 0,
      failedCount: 0,
      skippedCount: 1,
      removedTokenCount: 0,
    });

    const dbNotification = await prisma.notification.findUnique({
      where: { id: notificationIds[0] },
    });
    expect(dbNotification?.pushStatus).toBe(PushStatus.SKIPPED);
  }, 15000);

  it('dispatches to multiple tokens independently, updates SENT/FAILED accurately, and cleans up stale tokens without logging tokens', async () => {
    const app = createApp();
    const tag = uniqueTag();

    const regRes = await request(app).post('/api/v1/auth/register-org').send({
      organizationName: `PushMulti-${tag}`,
      email: `admin-multi-${tag}@example.com`,
      password: 'StrongPassword#123',
      firstName: 'Admin',
      lastName: 'Multi',
    });
    expect(regRes.status).toBe(201);
    const orgId = regRes.body.data.organization.id as string;
    const userId = regRes.body.data.user.id as string;
    const accessToken = regRes.body.data.accessToken as string;
    createdOrgIds.push(orgId);

    const validToken = `fcm-valid-${tag}-0123456789`;
    const transientFailToken = `fcm-transient-${tag}-0123456789`;
    const unregisteredToken = `fcm-unregistered-${tag}-0123456789`;
    const invalidToken = `fcm-invalid-${tag}-0123456789`;

    for (const token of [validToken, transientFailToken, unregisteredToken]) {
      const res = await request(app)
        .post('/api/v1/notifications/push-token')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ platform: PushPlatform.ANDROID, token });
      expect(res.status).toBe(201);
    }

    // Also invite a second user with NO registered device tokens and verify SKIPPED status
    const noDeviceUser = await prisma.user.create({
      data: {
        organizationId: orgId,
        email: `nodevice-${tag}@example.com`,
        passwordHash: 'hash-not-used-for-login',
        firstName: 'NoDevice',
        lastName: 'User',
        isActive: true,
        preference: {
          create: {
            pushNotifications: true,
          },
        },
      },
    });

    const entityId = crypto.randomUUID();
    const [notifForMultiId, notifForNoDeviceId] = await prisma.$transaction((tx) =>
      createNotificationsInTx(tx, [
        {
          organizationId: orgId,
          userId,
          type: NotificationType.ISSUE_REPORTED,
          title: 'Blocker Reported',
          message: 'Partial delivery across three devices',
          entityType: 'Issue',
          entityId,
        },
        {
          organizationId: orgId,
          userId: noDeviceUser.id,
          type: NotificationType.TASK_ASSIGNED,
          title: 'Assigned Without Device',
          message: 'No registered push devices',
          entityType: 'Task',
          entityId,
        },
      ])
    );

    const sentPayloads: TokenMessage[] = [];
    const partialMessagingClient: PushMessagingClient = {
      async sendEach(messages: TokenMessage[]): Promise<BatchResponse> {
        sentPayloads.push(...messages);
        const responses = messages.map((msg) => {
          if (msg.token === validToken) {
            return { success: true, messageId: `msg-${tag}-1` };
          }
          if (msg.token === transientFailToken) {
            return {
              success: false,
              error: {
                code: 'messaging/server-unavailable',
                message: 'Temporary FCM outage',
                toJSON: () => ({}),
              } as NonNullable<BatchResponse['responses'][number]['error']>,
            };
          }
          return {
            success: false,
            error: {
              code: 'messaging/registration-token-not-registered',
              message: `Requested entity was not found for token ${msg.token}`,
              toJSON: () => ({}),
            } as NonNullable<BatchResponse['responses'][number]['error']>,
          };
        });

        return {
          responses,
          successCount: responses.filter((r) => r.success).length,
          failureCount: responses.filter((r) => !r.success).length,
        };
      },
    };

    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    // 1. Partial multi-device success (1 SENT, 1 transient failure, 1 permanently unregistered) + 1 SKIPPED (no tokens)
    const partialSummary = await dispatchPendingPushNotifications(
      [notifForMultiId, notifForNoDeviceId],
      { messagingClient: partialMessagingClient }
    );

    expect(sentPayloads).toHaveLength(3);
    expect(sentPayloads[0]).toMatchObject({
      notification: {
        title: 'Blocker Reported',
        body: 'Partial delivery across three devices',
      },
      data: {
        notificationId: notifForMultiId,
        type: NotificationType.ISSUE_REPORTED,
        entityType: 'Issue',
        entityId,
      },
      android: {
        priority: 'high',
        notification: {
          channelId: 'workforce_alerts',
        },
      },
    });

    expect(partialSummary).toEqual({
      sentCount: 1,
      failedCount: 0,
      skippedCount: 1,
      removedTokenCount: 1,
    });

    const multiDbNotif = await prisma.notification.findUnique({ where: { id: notifForMultiId } });
    const noDeviceDbNotif = await prisma.notification.findUnique({ where: { id: notifForNoDeviceId } });
    expect(multiDbNotif?.pushStatus).toBe(PushStatus.SENT);
    expect(noDeviceDbNotif?.pushStatus).toBe(PushStatus.SKIPPED);

    // Confirm only unregisteredToken was deleted; validToken and transientFailToken remain
    const remainingTokens = await prisma.pushDeviceToken.findMany({
      where: { organizationId: orgId, userId },
      select: { token: true },
    });
    const remainingTokenValues = remainingTokens.map((t) => t.token);
    expect(remainingTokenValues).toContain(validToken);
    expect(remainingTokenValues).toContain(transientFailToken);
    expect(remainingTokenValues).not.toContain(unregisteredToken);

    // 2. All-device failure -> FAILED + invalid-registration-token cleanup, while preserving transient failure token
    await prisma.pushDeviceToken.deleteMany({ where: { token: validToken } });
    await request(app)
      .post('/api/v1/notifications/push-token')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ platform: PushPlatform.ANDROID, token: invalidToken });

    const [notifFailId] = await prisma.$transaction((tx) =>
      createNotificationsInTx(tx, [
        {
          organizationId: orgId,
          userId,
          type: NotificationType.APPROVAL_ACTIONED,
          title: 'All Devices Failed',
          message: 'Should be FAILED and clean up invalid token',
          entityType: 'Approval',
          entityId,
        },
      ])
    );

    const allFailClient: PushMessagingClient = {
      async sendEach(messages: TokenMessage[]): Promise<BatchResponse> {
        const responses = messages.map((msg) => ({
          success: false,
          error: {
            code:
              msg.token === invalidToken
                ? 'messaging/invalid-registration-token'
                : 'messaging/internal-error',
            message: `Error with token ${msg.token}`,
            toJSON: () => ({}),
          } as NonNullable<BatchResponse['responses'][number]['error']>,
        }));
        return {
          responses,
          successCount: 0,
          failureCount: responses.length,
        };
      },
    };

    const failSummary = await dispatchPendingPushNotifications([notifFailId], {
      messagingClient: allFailClient,
    });
    expect(failSummary).toEqual({
      sentCount: 0,
      failedCount: 1,
      skippedCount: 0,
      removedTokenCount: 1,
    });

    const failDbNotif = await prisma.notification.findUnique({ where: { id: notifFailId } });
    expect(failDbNotif?.pushStatus).toBe(PushStatus.FAILED);

    const afterFailTokens = await prisma.pushDeviceToken.findMany({
      where: { organizationId: orgId, userId },
      select: { token: true },
    });
    expect(afterFailTokens.map((t) => t.token)).toEqual([transientFailToken]);

    // 3. Batch RPC rejection marks notification FAILED and never logs raw tokens
    const [notifTransportErrId] = await prisma.$transaction((tx) =>
      createNotificationsInTx(tx, [
        {
          organizationId: orgId,
          userId,
          type: NotificationType.SYSTEM,
          title: 'Transport Failure',
          message: 'Batch RPC throws error',
          entityType: 'Task',
          entityId,
        },
      ])
    );

    const throwingClient: PushMessagingClient = {
      async sendEach() {
        throw Object.assign(new Error(`RPC failed for ${transientFailToken}`), {
          code: 'messaging/internal-error',
        });
      },
    };

    const transportSummary = await dispatchPendingPushNotifications([notifTransportErrId], {
      messagingClient: throwingClient,
    });
    expect(transportSummary).toEqual({
      sentCount: 0,
      failedCount: 1,
      skippedCount: 0,
      removedTokenCount: 0,
    });

    const transportDbNotif = await prisma.notification.findUnique({
      where: { id: notifTransportErrId },
    });
    expect(transportDbNotif?.pushStatus).toBe(PushStatus.FAILED);

    // Verify no raw tokens appeared in any console log
    const allConsoleOutput = [
      ...logSpy.mock.calls.flat().map(String),
      ...warnSpy.mock.calls.flat().map(String),
      ...errSpy.mock.calls.flat().map(String),
      ...infoSpy.mock.calls.flat().map(String),
    ].join(' ');
    for (const secretToken of [validToken, transientFailToken, unregisteredToken, invalidToken]) {
      expect(allConsoleOutput).not.toContain(secretToken);
    }
  }, 15000);
});
