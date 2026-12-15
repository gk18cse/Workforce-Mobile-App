import {
  ApprovalStatus,
  AuditAction,
  NotificationType,
  Prisma,
  TaskStatus,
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
import { ApprovalDecisionInput, ListApprovalsQuery } from './approvals.schemas';

const approvalSelect = {
  id: true,
  organizationId: true,
  taskId: true,
  stageId: true,
  requesterId: true,
  approverId: true,
  status: true,
  comments: true,
  requestedAt: true,
  actionedAt: true,
  createdAt: true,
  updatedAt: true,
  task: {
    select: { id: true, title: true, status: true, assigneeId: true, version: true },
  },
  stage: {
    select: { id: true, name: true, isFinal: true, requiresApproval: true },
  },
  requester: {
    select: { id: true, firstName: true, lastName: true, email: true, role: true },
  },
  approver: {
    select: { id: true, firstName: true, lastName: true, email: true, role: true },
  },
} satisfies Prisma.ApprovalSelect;

export async function listApprovals(organizationId: string, query: ListApprovalsQuery) {
  const { skip, take } = getPaginationOffset(query.page, query.limit);

  const andFilters: Prisma.ApprovalWhereInput[] = [{ organizationId }];
  if (query.status) {
    andFilters.push({ status: query.status });
  }
  if (query.taskId) {
    andFilters.push({ taskId: query.taskId });
  }

  const where: Prisma.ApprovalWhereInput = { AND: andFilters };

  const [items, total] = await Promise.all([
    prisma.approval.findMany({
      where,
      select: approvalSelect,
      orderBy: { requestedAt: 'desc' },
      skip,
      take,
    }),
    prisma.approval.count({ where }),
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

export async function processApprovalDecision(
  approvalId: string,
  organizationId: string,
  approverId: string,
  input: ApprovalDecisionInput,
  ipAddress?: string
) {
  // Resolve immutable taskId outside the transaction so the transaction acquires Task FOR UPDATE first,
  // before any snapshot read can establish a stale REPEATABLE READ view.
  const approvalMeta = await prisma.approval.findFirst({
    where: { id: approvalId, organizationId },
    select: { id: true, taskId: true },
  });

  if (!approvalMeta) {
    throw new AppError('Approval request not found', 404);
  }

  const now = new Date();

  const { approval, notificationIds } = await runWithDeadlockRetry(() =>
    prisma.$transaction(async (tx) => {
      // 1. Lock the Task row FIRST inside the transaction (canonical lock order matching reportIssue/resolveIssue).
      const lockedTasks = await tx.$queryRaw<
        Array<{
          id: string;
          title: string;
          status: TaskStatus;
          assigneeId: string | null;
          version: number;
        }>
      >`
        SELECT id, title, status, assigneeId, version
        FROM Task
        WHERE id = ${approvalMeta.taskId}
          AND organizationId = ${organizationId}
        FOR UPDATE
      `;

      const lockedTask = lockedTasks[0];
      if (!lockedTask) {
        throw new AppError('Task not found', 404);
      }

      // 2. Locking read on Approval row so status check sees latest committed state.
      const lockedApprovals = await tx.$queryRaw<
        Array<{
          id: string;
          taskId: string;
          stageId: string;
          requesterId: string;
          status: ApprovalStatus;
        }>
      >`
        SELECT id, taskId, stageId, requesterId, status
        FROM Approval
        WHERE id = ${approvalId}
          AND organizationId = ${organizationId}
          AND taskId = ${lockedTask.id}
        FOR UPDATE
      `;

      const existing = lockedApprovals[0];
      if (!existing) {
        throw new AppError('Approval request not found', 404);
      }

      // 3. Locking read on unresolved Issue blockers so concurrent reportIssue commits are never missed.
      const openIssueRows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id
        FROM Issue
        WHERE taskId = ${lockedTask.id}
          AND organizationId = ${organizationId}
          AND status IN ('OPEN', 'IN_PROGRESS')
        LIMIT 1
        FOR UPDATE
      `;

      const stage = await tx.workflowStage.findUnique({
        where: { id: existing.stageId },
        select: { id: true, name: true, isFinal: true },
      });
      if (!stage) {
        throw new AppError('Workflow stage not found', 404);
      }

      const isTaskBlocked =
        lockedTask.status === TaskStatus.BLOCKED || openIssueRows.length > 0;

      if (input.decision === ApprovalStatus.APPROVED && isTaskBlocked) {
        throw new AppError(
          'Cannot approve a blocked task while open blocker issues remain',
          409
        );
      }

      const updated = await tx.approval.updateMany({
        where: {
          id: approvalId,
          organizationId,
          status: ApprovalStatus.PENDING,
        },
        data: {
          status: input.decision,
          approverId,
          comments: input.comments ?? null,
          actionedAt: now,
        },
      });

      if (updated.count !== 1) {
        throw new AppError('Approval request has already been processed', 409);
      }

      const nextTaskStatus =
        input.decision === ApprovalStatus.APPROVED
          ? stage.isFinal
            ? TaskStatus.COMPLETED
            : TaskStatus.APPROVED
          : isTaskBlocked
            ? TaskStatus.BLOCKED
            : TaskStatus.IN_PROGRESS;

      const taskUpdated = await tx.task.updateMany({
        where: {
          id: lockedTask.id,
          organizationId,
          version: lockedTask.version,
          ...(input.decision === ApprovalStatus.APPROVED
            ? { status: { not: TaskStatus.BLOCKED } }
            : {}),
        },
        data: {
          status: nextTaskStatus,
          version: { increment: 1 },
        },
      });

      if (taskUpdated.count !== 1) {
        throw new AppError('Task state changed concurrently during approval', 409);
      }

      await recordTaskActivity(tx, {
        organizationId,
        taskId: lockedTask.id,
        actorId: approverId,
        action: AuditAction.APPROVAL_ACTIONED,
        previousState: { approvalStatus: ApprovalStatus.PENDING, taskStatus: lockedTask.status },
        newState: { approvalStatus: input.decision, taskStatus: nextTaskStatus },
        remarks: input.comments ?? null,
        ipAddress,
      });

      const recipients = new Set<string>();
      if (existing.requesterId !== approverId) {
        recipients.add(existing.requesterId);
      }
      if (lockedTask.assigneeId && lockedTask.assigneeId !== approverId) {
        recipients.add(lockedTask.assigneeId);
      }

      const createdIds = await createNotificationsInTx(
        tx,
        Array.from(recipients).map((userId) => ({
          organizationId,
          userId,
          type: NotificationType.APPROVAL_ACTIONED,
          title: `Approval ${input.decision === ApprovalStatus.APPROVED ? 'Approved' : 'Rejected'}`,
          message: `Stage "${stage.name}" on "${lockedTask.title}" was ${input.decision.toLowerCase()}.`,
          entityType: 'Approval',
          entityId: existing.id,
        }))
      );

      const refreshed = await tx.approval.findFirst({
        where: { id: approvalId, organizationId },
        select: approvalSelect,
      });

      return { approval: refreshed, notificationIds: createdIds };
    })
  );

  triggerPushDispatch(notificationIds);
  return approval;
}
