import { ApprovalStatus, Prisma, UserRole } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/errorHandler';
import { CalendarEventsQuery, MAX_CALENDAR_RANGE_DAYS } from './calendar.schemas';

const CALENDAR_QUERY_LIMIT = 200;
const MAX_CALENDAR_RANGE_MS = MAX_CALENDAR_RANGE_DAYS * 24 * 60 * 60 * 1000;

export interface CalendarEventItem {
  id: string;
  entityType: 'Task' | 'Project' | 'Approval';
  entityId: string;
  title: string;
  date: Date;
  status: string;
  priority?: string;
}

export async function listCalendarEvents(
  organizationId: string,
  userId: string,
  role: UserRole,
  query: CalendarEventsQuery
) {
  const now = new Date();
  const startDate =
    query.startDate ??
    (query.endDate
      ? new Date(query.endDate.getTime() - 45 * 24 * 60 * 60 * 1000)
      : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)));
  const endDate =
    query.endDate ?? new Date(startDate.getTime() + 45 * 24 * 60 * 60 * 1000);

  if (endDate < startDate) {
    throw new AppError('endDate cannot be earlier than startDate', 400);
  }
  if (endDate.getTime() - startDate.getTime() > MAX_CALENDAR_RANGE_MS) {
    throw new AppError(
      `Calendar date range cannot exceed ${MAX_CALENDAR_RANGE_DAYS} days`,
      400
    );
  }

  const taskWhere: Prisma.TaskWhereInput = {
    AND: [
      { organizationId },
      { dueDate: { gte: startDate, lte: endDate } },
      ...(role === UserRole.EMPLOYEE
        ? [{ OR: [{ assigneeId: userId }, { creatorId: userId }] }]
        : []),
    ],
  };

  const approvalWhere: Prisma.ApprovalWhereInput = {
    organizationId,
    status: ApprovalStatus.PENDING,
    requestedAt: { gte: startDate, lte: endDate },
    ...(role === UserRole.EMPLOYEE ? { requesterId: userId } : {}),
  };

  const [tasks, projects, approvals] = await Promise.all([
    prisma.task.findMany({
      where: taskWhere,
      select: {
        id: true,
        title: true,
        dueDate: true,
        status: true,
        priority: true,
      },
      orderBy: { dueDate: 'asc' },
      take: CALENDAR_QUERY_LIMIT,
    }),
    prisma.project.findMany({
      where: {
        organizationId,
        deadline: { gte: startDate, lte: endDate },
      },
      select: {
        id: true,
        name: true,
        deadline: true,
        status: true,
      },
      orderBy: { deadline: 'asc' },
      take: CALENDAR_QUERY_LIMIT,
    }),
    prisma.approval.findMany({
      where: approvalWhere,
      select: {
        id: true,
        requestedAt: true,
        status: true,
        task: { select: { title: true } },
        stage: { select: { name: true } },
      },
      orderBy: { requestedAt: 'asc' },
      take: CALENDAR_QUERY_LIMIT,
    }),
  ]);

  const events: CalendarEventItem[] = [
    ...tasks
      .filter((t) => t.dueDate !== null)
      .map((t) => ({
        id: `task-${t.id}`,
        entityType: 'Task' as const,
        entityId: t.id,
        title: t.title,
        date: t.dueDate as Date,
        status: t.status,
        priority: t.priority,
      })),
    ...projects
      .filter((p) => p.deadline !== null)
      .map((p) => ({
        id: `project-${p.id}`,
        entityType: 'Project' as const,
        entityId: p.id,
        title: p.name,
        date: p.deadline as Date,
        status: p.status,
      })),
    ...approvals.map((a) => ({
      id: `approval-${a.id}`,
      entityType: 'Approval' as const,
      entityId: a.id,
      title: `Approval: ${a.task.title} (${a.stage.name})`,
      date: a.requestedAt,
      status: a.status,
    })),
  ].sort((a, b) => a.date.getTime() - b.date.getTime());

  return {
    range: {
      startDate: startDate.toISOString(),
      endDate: endDate.toISOString(),
    },
    events,
  };
}
