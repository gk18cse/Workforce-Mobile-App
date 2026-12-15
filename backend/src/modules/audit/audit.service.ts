import { Prisma, UserRole } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { getPaginationOffset } from '../../utils/schemas';
import { ListAuditLogsQuery } from './audit.schemas';

export async function listAuditLogs(
  organizationId: string,
  userId: string,
  role: UserRole,
  query: ListAuditLogsQuery
) {
  const { skip, take } = getPaginationOffset(query.page, query.limit);

  if (role === UserRole.EMPLOYEE) {
    const andFilters: Prisma.TaskActivityLogWhereInput[] = [
      { organizationId },
      {
        task: {
          OR: [{ assigneeId: userId }, { creatorId: userId }],
        },
      },
    ];

    if (query.entityId) {
      andFilters.push({ taskId: query.entityId });
    }
    if (query.action) {
      andFilters.push({ action: query.action });
    }
    if (query.actorId) {
      andFilters.push({ actorId: query.actorId });
    }

    const where: Prisma.TaskActivityLogWhereInput = { AND: andFilters };

    const [items, total] = await Promise.all([
      prisma.taskActivityLog.findMany({
        where,
        include: {
          actor: {
            select: { id: true, firstName: true, lastName: true, email: true, role: true },
          },
          task: {
            select: { id: true, title: true },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      prisma.taskActivityLog.count({ where }),
    ]);

    return {
      items: items.map((entry) => ({
        id: entry.id,
        organizationId: entry.organizationId,
        actorId: entry.actorId,
        actor: entry.actor,
        entityType: 'Task',
        entityId: entry.taskId,
        task: entry.task,
        action: entry.action,
        previousState: entry.previousState,
        newState: entry.newState,
        remarks: entry.remarks,
        createdAt: entry.createdAt,
      })),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit) || 1,
      },
    };
  }

  const andFilters: Prisma.AuditLogWhereInput[] = [{ organizationId }];
  if (query.entityType) {
    andFilters.push({ entityType: query.entityType });
  }
  if (query.entityId) {
    andFilters.push({ entityId: query.entityId });
  }
  if (query.action) {
    andFilters.push({ action: query.action });
  }
  if (query.actorId) {
    andFilters.push({ actorId: query.actorId });
  }

  const where: Prisma.AuditLogWhereInput = { AND: andFilters };

  const [items, total] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      include: {
        actor: {
          select: { id: true, firstName: true, lastName: true, email: true, role: true },
        },
      },
      orderBy: { createdAt: 'desc' },
      skip,
      take,
    }),
    prisma.auditLog.count({ where }),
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
