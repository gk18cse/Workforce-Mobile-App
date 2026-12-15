import {
  AuditAction,
  IssueStatus,
  NotificationType,
  Prisma,
  TaskStatus,
  UserRole,
} from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/errorHandler';
import { recordTaskActivity } from '../../utils/auditLogger';
import { getPaginationOffset } from '../../utils/schemas';
import { runWithDeadlockRetry } from '../../utils/transaction';
import {
  createNotificationsInTx,
  triggerPushDispatch,
} from '../notifications/notifications.service';
import { assertTaskAccess } from '../tasks/tasks.guards';
import { CreateIssueInput, ListIssuesQuery, ResolveIssueInput } from './issues.schemas';

const issueSelect = {
  id: true,
  organizationId: true,
  taskId: true,
  reporterId: true,
  resolverId: true,
  title: true,
  description: true,
  priority: true,
  status: true,
  resolutionDetails: true,
  reportedAt: true,
  resolvedAt: true,
  createdAt: true,
  updatedAt: true,
  task: {
    select: { id: true, title: true, status: true, assigneeId: true, creatorId: true },
  },
  reporter: {
    select: { id: true, firstName: true, lastName: true, email: true, role: true },
  },
  resolver: {
    select: { id: true, firstName: true, lastName: true, email: true, role: true },
  },
} satisfies Prisma.IssueSelect;

export async function listIssues(
  organizationId: string,
  userId: string,
  role: UserRole,
  query: ListIssuesQuery
) {
  const { skip, take } = getPaginationOffset(query.page, query.limit);

  const andFilters: Prisma.IssueWhereInput[] = [{ organizationId }];
  if (role === UserRole.EMPLOYEE) {
    andFilters.push({
      OR: [
        { reporterId: userId },
        { task: { assigneeId: userId } },
        { task: { creatorId: userId } },
      ],
    });
  }
  if (query.status) {
    andFilters.push({ status: query.status });
  }
  if (query.priority) {
    andFilters.push({ priority: query.priority });
  }
  if (query.taskId) {
    andFilters.push({ taskId: query.taskId });
  }

  const where: Prisma.IssueWhereInput = { AND: andFilters };

  const [items, total] = await Promise.all([
    prisma.issue.findMany({
      where,
      select: issueSelect,
      orderBy: { reportedAt: 'desc' },
      skip,
      take,
    }),
    prisma.issue.count({ where }),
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

export async function reportIssue(
  taskId: string,
  organizationId: string,
  reporterId: string,
  role: UserRole,
  input: CreateIssueInput,
  ipAddress?: string
) {
  const { issue, notificationIds } = await runWithDeadlockRetry(() =>
    prisma.$transaction(async (tx) => {
      // Lock the Task row FIRST inside the transaction before any ordinary snapshot reads.
      const lockedTasks = await tx.$queryRaw<
        Array<{
          id: string;
          title: string;
          status: TaskStatus;
          assigneeId: string | null;
          creatorId: string;
          version: number;
        }>
      >`
        SELECT id, title, status, assigneeId, creatorId, version
        FROM Task
        WHERE id = ${taskId}
          AND organizationId = ${organizationId}
        FOR UPDATE
      `;

      const task = lockedTasks[0];
      if (!task) {
        throw new AppError('Task not found', 404);
      }

      assertTaskAccess(reporterId, role, task);

      const createdIssue = await tx.issue.create({
        data: {
          organizationId,
          taskId,
          reporterId,
          title: input.title,
          description: input.description,
          priority: input.priority,
          status: IssueStatus.OPEN,
        },
        select: issueSelect,
      });

      const taskUpdated = await tx.task.updateMany({
        where: {
          id: taskId,
          organizationId,
          version: task.version,
        },
        data: {
          status: TaskStatus.BLOCKED,
          version: { increment: 1 },
        },
      });

      if (taskUpdated.count !== 1) {
        throw new AppError('Task was modified concurrently while reporting issue', 409);
      }

      await recordTaskActivity(tx, {
        organizationId,
        taskId,
        actorId: reporterId,
        action: AuditAction.ISSUE_REPORTED,
        previousState: { status: task.status },
        newState: { status: TaskStatus.BLOCKED, issueId: createdIssue.id, title: createdIssue.title },
        ipAddress,
      });

      const recipients = await tx.user.findMany({
        where: {
          organizationId,
          isActive: true,
          id: { not: reporterId },
          OR: [
            { role: { in: [UserRole.ADMIN, UserRole.MANAGER] } },
            ...(task.assigneeId ? [{ id: task.assigneeId }] : []),
          ],
        },
        select: { id: true },
      });

      const createdIds = await createNotificationsInTx(
        tx,
        recipients.map((recipient) => ({
          organizationId,
          userId: recipient.id,
          type: NotificationType.ISSUE_REPORTED,
          title: 'Task Blocker Reported',
          message: `Blocker "${createdIssue.title}" reported on task "${task.title}".`,
          entityType: 'Issue',
          entityId: createdIssue.id,
        }))
      );

      const refreshedIssue = await tx.issue.findFirst({
        where: { id: createdIssue.id, organizationId },
        select: issueSelect,
      });

      return { issue: refreshedIssue ?? createdIssue, notificationIds: createdIds };
    })
  );

  triggerPushDispatch(notificationIds);
  return issue;
}

export async function resolveIssue(
  issueId: string,
  organizationId: string,
  resolverId: string,
  input: ResolveIssueInput,
  ipAddress?: string
) {
  const issueMeta = await prisma.issue.findFirst({
    where: { id: issueId, organizationId },
    select: { id: true, taskId: true },
  });
  if (!issueMeta) {
    throw new AppError('Issue not found', 404);
  }

  const now = new Date();

  const { issue, notificationIds } = await runWithDeadlockRetry(() =>
    prisma.$transaction(async (tx) => {
      // Lock the Task row FIRST to maintain a single canonical lock order across issue & approval flows.
      const lockedTasks = await tx.$queryRaw<
        Array<{
          id: string;
          title: string;
          status: TaskStatus;
          assigneeId: string | null;
          currentStageId: string;
          version: number;
        }>
      >`
        SELECT id, title, status, assigneeId, currentStageId, version
        FROM Task
        WHERE id = ${issueMeta.taskId}
          AND organizationId = ${organizationId}
        FOR UPDATE
      `;

      const lockedTask = lockedTasks[0];
      if (!lockedTask) {
        throw new AppError('Task not found', 404);
      }

      const lockedIssues = await tx.$queryRaw<
        Array<{
          id: string;
          title: string;
          status: IssueStatus;
          reporterId: string;
        }>
      >`
        SELECT id, title, status, reporterId
        FROM Issue
        WHERE id = ${issueId}
          AND organizationId = ${organizationId}
          AND taskId = ${lockedTask.id}
        FOR UPDATE
      `;

      const existing = lockedIssues[0];
      if (!existing) {
        throw new AppError('Issue not found', 404);
      }

      const updated = await tx.issue.updateMany({
        where: {
          id: issueId,
          organizationId,
          status: { in: [IssueStatus.OPEN, IssueStatus.IN_PROGRESS] },
        },
        data: {
          status: input.status,
          resolverId,
          resolutionDetails: input.resolutionDetails,
          resolvedAt: now,
        },
      });

      if (updated.count !== 1) {
        throw new AppError('Issue has already been resolved or closed', 409);
      }

      const remainingOpenRows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id
        FROM Issue
        WHERE taskId = ${lockedTask.id}
          AND organizationId = ${organizationId}
          AND status IN ('OPEN', 'IN_PROGRESS')
        LIMIT 1
        FOR UPDATE
      `;

      let newTaskStatus = lockedTask.status;
      if (remainingOpenRows.length === 0 && lockedTask.status === TaskStatus.BLOCKED) {
        const pendingApprovalRows = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id
          FROM Approval
          WHERE taskId = ${lockedTask.id}
            AND organizationId = ${organizationId}
            AND stageId = ${lockedTask.currentStageId}
            AND status = 'PENDING'
          LIMIT 1
          FOR UPDATE
        `;

        newTaskStatus =
          pendingApprovalRows.length > 0 ? TaskStatus.IN_REVIEW : TaskStatus.IN_PROGRESS;

        const taskUpdated = await tx.task.updateMany({
          where: {
            id: lockedTask.id,
            organizationId,
            version: lockedTask.version,
          },
          data: {
            status: newTaskStatus,
            version: { increment: 1 },
          },
        });

        if (taskUpdated.count !== 1) {
          throw new AppError('Task was modified concurrently while resolving issue', 409);
        }
      }

      await recordTaskActivity(tx, {
        organizationId,
        taskId: lockedTask.id,
        actorId: resolverId,
        action: AuditAction.ISSUE_RESOLVED,
        previousState: { issueStatus: existing.status, taskStatus: lockedTask.status },
        newState: { issueStatus: input.status, taskStatus: newTaskStatus },
        remarks: input.resolutionDetails,
        ipAddress,
      });

      const recipientSet = new Set<string>();
      if (existing.reporterId !== resolverId) {
        recipientSet.add(existing.reporterId);
      }
      if (lockedTask.assigneeId && lockedTask.assigneeId !== resolverId) {
        recipientSet.add(lockedTask.assigneeId);
      }

      const createdIds = await createNotificationsInTx(
        tx,
        Array.from(recipientSet).map((userId) => ({
          organizationId,
          userId,
          type: NotificationType.ISSUE_RESOLVED,
          title: 'Blocker Resolved',
          message: `Blocker "${existing.title}" on "${lockedTask.title}" was resolved.`,
          entityType: 'Issue',
          entityId: existing.id,
        }))
      );

      const resolvedIssue = await tx.issue.findFirst({
        where: { id: issueId, organizationId },
        select: issueSelect,
      });

      return { issue: resolvedIssue, notificationIds: createdIds };
    })
  );

  triggerPushDispatch(notificationIds);
  return issue;
}
