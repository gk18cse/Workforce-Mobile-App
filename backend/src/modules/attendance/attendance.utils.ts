import { AppError } from '../../middleware/errorHandler';
import { isValidTimezone } from '../../utils/schemas';

export function calculateDurationMinutes(checkInAt: Date, checkOutAt: Date): number {
  const diffMs = checkOutAt.getTime() - checkInAt.getTime();
  if (diffMs < 0) {
    throw new AppError('Check-out time cannot be earlier than check-in time', 400);
  }
  return Math.round(diffMs / 60_000);
}

function getTimezoneParts(date: Date, timeZone: string): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
} {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  const parts = formatter.formatToParts(date);
  const map = new Map<string, number>();
  for (const part of parts) {
    if (part.type !== 'literal') {
      map.set(part.type, Number(part.value));
    }
  }

  const rawHour = map.get('hour') ?? 0;
  return {
    year: map.get('year') ?? date.getUTCFullYear(),
    month: map.get('month') ?? date.getUTCMonth() + 1,
    day: map.get('day') ?? date.getUTCDate(),
    hour: rawHour === 24 ? 0 : rawHour,
    minute: map.get('minute') ?? 0,
    second: map.get('second') ?? 0,
  };
}

function getTimezoneOffsetMs(utcDate: Date, timeZone: string): number {
  const p = getTimezoneParts(utcDate, timeZone);
  const asUtcMs = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second, 0);
  const baseMs = Math.floor(utcDate.getTime() / 1000) * 1000;
  return asUtcMs - baseMs;
}

export function getLocalDayBoundsUtc(
  referenceDate: Date,
  timeZone: string
): { startUtc: Date; endUtc: Date; localDate: string; timezone: string } {
  const safeTimezone = isValidTimezone(timeZone) ? timeZone : 'UTC';
  const parts = getTimezoneParts(referenceDate, safeTimezone);

  const localMidnightGuessUtc = Date.UTC(parts.year, parts.month - 1, parts.day, 0, 0, 0, 0);
  const offsetAtStart = getTimezoneOffsetMs(new Date(localMidnightGuessUtc), safeTimezone);
  const startUtcMs = localMidnightGuessUtc - offsetAtStart;

  const nextLocalMidnightGuessUtc = Date.UTC(parts.year, parts.month - 1, parts.day + 1, 0, 0, 0, 0);
  const offsetAtEnd = getTimezoneOffsetMs(new Date(nextLocalMidnightGuessUtc), safeTimezone);
  const endUtcMs = nextLocalMidnightGuessUtc - offsetAtEnd;

  const mm = String(parts.month).padStart(2, '0');
  const dd = String(parts.day).padStart(2, '0');

  return {
    startUtc: new Date(startUtcMs),
    endUtc: new Date(endUtcMs),
    localDate: `${parts.year}-${mm}-${dd}`,
    timezone: safeTimezone,
  };
}
