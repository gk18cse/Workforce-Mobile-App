import {
  ApprovalStatus,
  IssueStatus,
  Prisma,
  TaskStatus,
  UserRole,
} from '@prisma/client';
import { prisma } from '../../config/prisma';
import { getLocalDayBoundsUtc } from '../attendance/attendance.utils';
import { AnalyticsReportsQuery } from './analytics.schemas';

export async function getDashboardAnalytics(
  organizationId: string,
  userId: string,
  role: UserRole,
  timezone: string
) {
  const now = new Date();
  const todayBounds = getLocalDayBoundsUtc(now, timezone);

  const taskScope: Prisma.TaskWhereInput =
    role === UserRole.EMPLOYEE
      ? { organizationId, OR: [{ assigneeId: userId }, { creatorId: userId }] }
      : { organizationId };

  const issueScope: Prisma.IssueWhereInput =
    role === UserRole.EMPLOYEE
      ? {
          organizationId,
          status: { in: [IssueStatus.OPEN, IssueStatus.IN_PROGRESS] },
          OR: [{ reporterId: userId }, { task: { assigneeId: userId } }, { task: { creatorId: userId } }],
        }
      : {
          organizationId,
          status: { in: [IssueStatus.OPEN, IssueStatus.IN_PROGRESS] },
        };

  const [
    tasksByStatusRaw,
    tasksByPriorityRaw,
    overdueTasks,
    openIssuesCount,
    unreadNotifications,
    myTodaySessions,
    activeCheckInsCount,
    pendingApprovalsCount,
    totalUsersCount,
    totalProjectsCount,
    totalDepartmentsCount,
  ] = await Promise.all([
    prisma.task.groupBy({
      by: ['status'],
      where: taskScope,
      _count: { _all: true },
    }),
    prisma.task.groupBy({
      by: ['priority'],
      where: taskScope,
      _count: { _all: true },
    }),
    prisma.task.count({
      where: {
        AND: [
          taskScope,
          {
            dueDate: { lt: now },
            status: { notIn: [TaskStatus.COMPLETED, TaskStatus.CANCELLED] },
          },
        ],
      },
    }),
    prisma.issue.count({ where: issueScope }),
    prisma.notification.count({
      where: { organizationId, userId, isRead: false },
    }),
    prisma.attendanceSession.findMany({
      where: {
        organizationId,
        userId,
        checkInAt: { gte: todayBounds.startUtc, lt: todayBounds.endUtc },
      },
      select: { durationMinutes: true, checkOutAt: true },
    }),
    role === UserRole.EMPLOYEE
      ? Promise.resolve(null)
      : prisma.attendanceSession.count({
          where: { organizationId, checkOutAt: null },
        }),
    role === UserRole.EMPLOYEE
      ? prisma.approval.count({
          where: { organizationId, requesterId: userId, status: ApprovalStatus.PENDING },
        })
      : prisma.approval.count({
          where: { organizationId, status: ApprovalStatus.PENDING },
        }),
    role === UserRole.EMPLOYEE
      ? Promise.resolve(null)
      : prisma.user.count({ where: { organizationId, isActive: true } }),
    prisma.project.count({ where: { organizationId } }),
    role === UserRole.EMPLOYEE
      ? Promise.resolve(null)
      : prisma.department.count({ where: { organizationId } }),
  ]);

  const tasksByStatus: Record<string, number> = {};
  let totalTasks = 0;
  for (const row of tasksByStatusRaw) {
    tasksByStatus[row.status] = row._count._all;
    totalTasks += row._count._all;
  }

  const tasksByPriority: Record<string, number> = {};
  for (const row of tasksByPriorityRaw) {
    tasksByPriority[row.priority] = row._count._all;
  }

  const myMinutesToday = myTodaySessions.reduce(
    (sum, s) => sum + (s.durationMinutes ?? 0),
    0
  );
  const isCheckedInToday = myTodaySessions.some((s) => s.checkOutAt === null);

  return {
    role,
    totalTasks,
    overdueTasks,
    tasksByStatus,
    tasksByPriority,
    openIssuesCount,
    pendingApprovalsCount,
    unreadNotifications,
    totalProjectsCount,
    myAttendanceToday: {
      minutesLogged: myMinutesToday,
      isCheckedIn: isCheckedInToday,
    },
    ...(role !== UserRole.EMPLOYEE
      ? {
          activeUsersCount: totalUsersCount,
          totalDepartmentsCount,
          activeCheckInsCount,
        }
      : {}),
  };
}

export async function getAnalyticsReports(
  organizationId: string,
  query: AnalyticsReportsQuery
) {
  const endDate = query.endDate ?? new Date();
  const startDate =
    query.startDate ?? new Date(endDate.getTime() - 30 * 24 * 60 * 60 * 1000);

  const taskWhere: Prisma.TaskWhereInput = {
    organizationId,
    createdAt: { gte: startDate, lte: endDate },
    ...(query.departmentId
      ? { project: { departmentId: query.departmentId } }
      : {}),
  };

  const [
    tasksByStatus,
    tasksByPriority,
    issuesByStatus,
    approvalsByStatus,
    attendanceAggregate,
    projectsByStatus,
  ] = await Promise.all([
    prisma.task.groupBy({
      by: ['status'],
      where: taskWhere,
      _count: { _all: true },
    }),
    prisma.task.groupBy({
      by: ['priority'],
      where: taskWhere,
      _count: { _all: true },
    }),
    prisma.issue.groupBy({
      by: ['status'],
      where: {
        organizationId,
        reportedAt: { gte: startDate, lte: endDate },
      },
      _count: { _all: true },
    }),
    prisma.approval.groupBy({
      by: ['status'],
      where: {
        organizationId,
        requestedAt: { gte: startDate, lte: endDate },
      },
      _count: { _all: true },
    }),
    prisma.attendanceSession.aggregate({
      where: {
        organizationId,
        checkInAt: { gte: startDate, lte: endDate },
        durationMinutes: { not: null },
      },
      _sum: { durationMinutes: true },
      _count: { _all: true },
    }),
    prisma.project.groupBy({
      by: ['status'],
      where: {
        organizationId,
        ...(query.departmentId ? { departmentId: query.departmentId } : {}),
      },
      _count: { _all: true },
    }),
  ]);

  const totalMinutes = attendanceAggregate._sum.durationMinutes ?? 0;

  return {
    range: {
      startDate: startDate.toISOString(),
      endDate: endDate.toISOString(),
    },
    tasksByStatus: tasksByStatus.map((r) => ({ status: r.status, count: r._count._all })),
    tasksByPriority: tasksByPriority.map((r) => ({ priority: r.priority, count: r._count._all })),
    issuesByStatus: issuesByStatus.map((r) => ({ status: r.status, count: r._count._all })),
    approvalsByStatus: approvalsByStatus.map((r) => ({ status: r.status, count: r._count._all })),
    projectsByStatus: projectsByStatus.map((r) => ({ status: r.status, count: r._count._all })),
    attendanceSummary: {
      completedSessions: attendanceAggregate._count._all,
      totalMinutes,
      totalHours: Number((totalMinutes / 60).toFixed(2)),
    },
  };
}
