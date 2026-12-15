import { Prisma, UserRole } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/errorHandler';
import { getPaginationOffset } from '../../utils/schemas';
import {
  AttendanceHistoryQuery,
  CheckInInput,
  CheckOutInput,
} from './attendance.schemas';
import { calculateDurationMinutes, getLocalDayBoundsUtc } from './attendance.utils';

export async function getTodayAttendance(
  userId: string,
  organizationId: string,
  userTimezone: string
) {
  const now = new Date();
  const bounds = getLocalDayBoundsUtc(now, userTimezone);

  const [sessions, openSession] = await Promise.all([
    prisma.attendanceSession.findMany({
      where: {
        organizationId,
        userId,
        checkInAt: {
          gte: bounds.startUtc,
          lt: bounds.endUtc,
        },
      },
      orderBy: { checkInAt: 'desc' },
    }),
    prisma.attendanceSession.findFirst({
      where: {
        organizationId,
        userId,
        checkOutAt: null,
      },
      orderBy: { checkInAt: 'desc' },
    }),
  ]);

  const totalMinutesToday = sessions.reduce(
    (sum, session) => sum + (session.durationMinutes ?? 0),
    0
  );

  return {
    localDate: bounds.localDate,
    timezone: bounds.timezone,
    isCheckedIn: openSession !== null,
    activeSession: openSession,
    sessions,
    totalMinutesToday,
  };
}

export async function getAttendanceHistory(
  organizationId: string,
  requesterId: string,
  requesterRole: UserRole,
  query: AttendanceHistoryQuery
) {
  let targetUserId = requesterId;

  if (query.userId && query.userId !== requesterId) {
    if (requesterRole === UserRole.EMPLOYEE) {
      throw new AppError('Employees can only view their own attendance history', 403);
    }

    const targetUser = await prisma.user.findFirst({
      where: { id: query.userId, organizationId },
      select: { id: true },
    });
    if (!targetUser) {
      throw new AppError('User not found in organization', 404);
    }
    targetUserId = query.userId;
  }

  const { skip, take } = getPaginationOffset(query.page, query.limit);
  const andFilters: Prisma.AttendanceSessionWhereInput[] = [
    { organizationId },
    ...(requesterRole === UserRole.EMPLOYEE || query.userId ? [{ userId: targetUserId }] : []),
  ];

  if (query.startDate) {
    andFilters.push({ checkInAt: { gte: query.startDate } });
  }
  if (query.endDate) {
    andFilters.push({ checkInAt: { lte: query.endDate } });
  }

  const where: Prisma.AttendanceSessionWhereInput = { AND: andFilters };

  const [items, total] = await Promise.all([
    prisma.attendanceSession.findMany({
      where,
      include: {
        user: {
          select: { id: true, firstName: true, lastName: true, email: true, role: true },
        },
      },
      orderBy: { checkInAt: 'desc' },
      skip,
      take,
    }),
    prisma.attendanceSession.count({ where }),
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

export async function checkIn(
  userId: string,
  organizationId: string,
  userTimezone: string,
  input: CheckInInput
) {
  const now = new Date();
  const effectiveTimezone = input.timezone ?? userTimezone ?? 'UTC';

  const session = await prisma.$transaction(async (tx) => {
    // Lock the user row to serialize concurrent check-in requests per user in MySQL InnoDB.
    await tx.$queryRaw`SELECT id FROM User WHERE id = ${userId} AND organizationId = ${organizationId} FOR UPDATE`;

    // Locking read ensures we observe the latest committed open session under REPEATABLE READ.
    const openRows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM AttendanceSession
      WHERE organizationId = ${organizationId}
        AND userId = ${userId}
        AND checkOutAt IS NULL
      LIMIT 1
      FOR UPDATE
    `;

    if (openRows.length > 0) {
      throw new AppError('You are already checked in. Please check out first.', 409);
    }

    return tx.attendanceSession.create({
      data: {
        organizationId,
        userId,
        checkInAt: now,
        timezone: effectiveTimezone,
        notes: input.notes ?? null,
      },
    });
  });

  return session;
}

export async function checkOut(
  userId: string,
  organizationId: string,
  input: CheckOutInput
) {
  const now = new Date();

  const session = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM User WHERE id = ${userId} AND organizationId = ${organizationId} FOR UPDATE`;

    const openRows = await tx.$queryRaw<
      Array<{ id: string; checkInAt: Date; notes: string | null }>
    >`
      SELECT id, checkInAt, notes FROM AttendanceSession
      WHERE organizationId = ${organizationId}
        AND userId = ${userId}
        AND checkOutAt IS NULL
      ORDER BY checkInAt DESC
      LIMIT 1
      FOR UPDATE
    `;

    const openSession = openRows[0];
    if (!openSession) {
      throw new AppError('No active check-in session found', 400);
    }

    const durationMinutes = calculateDurationMinutes(new Date(openSession.checkInAt), now);
    const mergedNotes = input.notes !== undefined ? input.notes : openSession.notes;

    const updated = await tx.attendanceSession.updateMany({
      where: {
        id: openSession.id,
        userId,
        organizationId,
        checkOutAt: null,
      },
      data: {
        checkOutAt: now,
        durationMinutes,
        notes: mergedNotes,
      },
    });

    if (updated.count !== 1) {
      throw new AppError('Attendance session was already checked out', 409);
    }

    return tx.attendanceSession.findFirst({
      where: { id: openSession.id, organizationId },
    });
  });

  return session;
}
