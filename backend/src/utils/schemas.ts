import { z } from 'zod';

export function isValidTimezone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const timezoneSchema = z
  .string()
  .trim()
  .min(1, 'Timezone is required')
  .max(64, 'Timezone must be at most 64 characters')
  .refine(isValidTimezone, 'Invalid IANA timezone');

export const safeHttpUrlSchema = z
  .string()
  .trim()
  .max(500, 'URL must be at most 500 characters')
  .refine((val) => {
    try {
      const parsed = new URL(val);
      if (!parsed.hostname) {
        return false;
      }
      if (process.env.NODE_ENV === 'production') {
        return parsed.protocol === 'https:';
      }
      return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
      return false;
    }
  }, 'URL must use a valid HTTPS (or HTTP in non-production) address');

export const uuidParamSchema = z
  .object({
    id: z.string().uuid('Invalid identifier format'),
  })
  .strict();

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

export function getPaginationOffset(page: number, limit: number): { skip: number; take: number } {
  return {
    skip: (page - 1) * limit,
    take: limit,
  };
}
