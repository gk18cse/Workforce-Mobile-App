import { PushPlatform } from '@prisma/client';
import { z } from 'zod';
import { paginationQuerySchema } from '../../utils/schemas';

export const listNotificationsQuerySchema = paginationQuerySchema
  .extend({
    isRead: z.enum(['true', 'false']).optional(),
  })
  .strict();

export const registerPushTokenSchema = z
  .object({
    platform: z.nativeEnum(PushPlatform),
    token: z.string().trim().min(10, 'Invalid push token').max(512),
  })
  .strict();

export const unregisterPushTokenSchema = z
  .object({
    token: z.string().trim().min(10, 'Invalid push token').max(512),
  })
  .strict();

export type ListNotificationsQuery = z.infer<typeof listNotificationsQuerySchema>;
export type RegisterPushTokenInput = z.infer<typeof registerPushTokenSchema>;
export type UnregisterPushTokenInput = z.infer<typeof unregisterPushTokenSchema>;
