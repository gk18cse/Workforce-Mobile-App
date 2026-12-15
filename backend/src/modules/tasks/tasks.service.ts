import crypto from 'node:crypto';
import path from 'node:path';
import {
  ApprovalStatus,
  AuditAction,
  IssueStatus,
  NotificationType,
  Prisma,
  TaskStatus,
  UserRole,
} from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/errorHandler';
import {
  readPrivateAttachment,
  removePrivateAttachment,
  savePrivateAttachment,
  validateAttachmentBuffer,
} from '../../middleware/upload';
import { recordTaskActivity } from '../../utils/auditLogger';
import { getPaginationOffset } from '../../utils/schemas';
import {
  createNotificationsInTx,
  triggerPushDispatch,
} from '../notifications/notifications.service';
import { assertTaskAccess, evaluateTaskUpdateGuards } from './tasks.guards';
import { CreateTaskInput, ListTasksQuery, UpdateTaskInput } from './tasks.schemas';

const taskSummarySelect = {
  id: true,
  organizationId: true,
  projectId: true,
  workflowId: true,
  currentStageId: true,
  assigneeId: true,
  creatorId: true,
  title: true,
  description: true,
  priority: true,
  status: true,
  dueDate: true,
  estimatedHours: true,
  actualHours: true,
  tags: true,
  version: true,
  createdAt: true,
  updatedAt: true,
  project: {
    select: { id: true, name: true, status: true },
  },
  currentStage: {
    select: {
      id: true,
      name: true,
      orderIndex: true,
      color: true,
      isInitial: true,
      isFinal: true,
      requiresApproval: true,
    },
  },
  assignee: {
    select: { id: true, firstName: true, lastName: true, email: true, role: true },
  },
  creator: {
    select: { id: true, firstName: true, lastName: true, email: true, role: true },
  },
  _count: {
    select: { attachments: true, issues: true, approvals: true },
  },
} satisfies Prisma.TaskSelect;

export async function listTasks(
  organizationId: string,
  userId: string,
  role: UserRole,
  query: ListTasksQuery
) {
  const { skip, take } = getPaginationOffset(query.page, query.limit);

  const andFilters: Prisma.TaskWhereInput[] = [{ organizationId }];

  if (role === UserRole.EMPLOYEE) {
    andFilters.push({
      OR: [{ assigneeId: userId }, { creatorId: userId }],
    });
  }

  if (query.status) {
    andFilters.push({ status: query.status });
  }
  if (query.priority) {
    andFilters.push({ priority: query.priority });
  }
  if (query.projectId) {
    andFilters.push({ projectId: query.projectId });
  }
  if (query.assigneeId) {
    andFilters.push({ assigneeId: query.assigneeId });
  }
  if (query.search) {
    andFilters.push({
      OR: [
        { title: { contains: query.search } },
        { description: { contains: query.search } },
      ],
    });
  }

  const where: Prisma.TaskWhereInput = { AND: andFilters };

  const [items, total] = await Promise.all([
    prisma.task.findMany({
      where,
      select: taskSummarySelect,
      orderBy: [{ createdAt: 'desc' }],
      skip,
      take,
    }),
    prisma.task.count({ where }),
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

export async function getTaskById(
  taskId: string,
  organizationId: string,
  userId: string,
  role: UserRole
) {
  const task = await prisma.task.findFirst({
    where: { id: taskId, organizationId },
    select: {
      ...taskSummarySelect,
      workflow: {
        select: {
          id: true,
          name: true,
          stages: {
            orderBy: { orderIndex: 'asc' },
          },
        },
      },
      attachments: {
        select: {
          id: true,
          originalName: true,
          mimeType: true,
          sizeBytes: true,
          uploadedById: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
      },
      issues: {
        orderBy: { reportedAt: 'desc' },
      },
      approvals: {
        orderBy: { requestedAt: 'desc' },
      },
      activityLogs: {
        orderBy: { createdAt: 'desc' },
        take: 50,
      },
    },
  });

  if (!task) {
    throw new AppError('Task not found', 404);
  }

  assertTaskAccess(userId, role, task);
  return task;
}

export async function createTask(
  organizationId: string,
  creatorId: string,
  role: UserRole,
  input: CreateTaskInput,
  ipAddress?: string
) {
  if (role === UserRole.EMPLOYEE) {
    if (input.assigneeId && input.assigneeId !== creatorId) {
      throw new AppError('Employees cannot assign tasks to other users', 403);
    }
    if (input.status === TaskStatus.COMPLETED || input.status === TaskStatus.APPROVED) {
      throw new AppError('Employees cannot create tasks directly as completed or approved', 403);
    }
  }

  const workflow = await prisma.workflow.findFirst({
    where: { id: input.workflowId, organizationId, isActive: true },
    include: { stages: { orderBy: { orderIndex: 'asc' } } },
  });
  if (!workflow || workflow.stages.length === 0) {
    throw new AppError('Active workflow not found in organization', 404);
  }

  const defaultInitialStage =
    workflow.stages.find((s) => s.isInitial) ?? workflow.stages[0];

  const initialStage = input.currentStageId
    ? workflow.stages.find((s) => s.id === input.currentStageId)
    : defaultInitialStage;

  if (!initialStage) {
    throw new AppError('Selected stage does not belong to this workflow', 400);
  }

  if (role === UserRole.EMPLOYEE && initialStage.id !== defaultInitialStage.id) {
    throw new AppError('Employees cannot create tasks bypassing the initial workflow stage', 403);
  }

  if (
    initialStage.requiresApproval &&
    (input.status === TaskStatus.COMPLETED || input.status === TaskStatus.APPROVED)
  ) {
    throw new AppError('Cannot bypass approval gate on initial stage', 403);
  }

  const initialApprovalOverrideRemarks =
    initialStage.id !== defaultInitialStage.id
      ? `Manager/Admin initial stage placement at "${initialStage.name}"`
      : null;

  if (input.projectId) {
    const project = await prisma.project.findFirst({
      where: { id: input.projectId, organizationId },
      select: { id: true },
    });
    if (!project) {
      throw new AppError('Project not found in organization', 404);
    }
  }

  if (input.assigneeId) {
    const assignee = await prisma.user.findFirst({
      where: { id: input.assigneeId, organizationId, isActive: true },
      select: { id: true },
    });
    if (!assignee) {
      throw new AppError('Assignee not found or inactive in organization', 404);
    }
  }

  const { task, notificationIds } = await prisma.$transaction(async (tx) => {
    const created = await tx.task.create({
      data: {
        organizationId,
        projectId: input.projectId ?? null,
        workflowId: workflow.id,
        currentStageId: initialStage.id,
        assigneeId: input.assigneeId ?? null,
        creatorId,
        title: input.title,
        description: input.description ?? null,
        priority: input.priority,
        status: input.status,
        dueDate: input.dueDate ?? null,
        estimatedHours: input.estimatedHours ?? null,
        tags: input.tags ?? null,
        version: 1,
      },
      select: taskSummarySelect,
    });

    await recordTaskActivity(tx, {
      organizationId,
      taskId: created.id,
      actorId: creatorId,
      action: AuditAction.TASK_CREATED,
      newState: {
        title: created.title,
        status: created.status,
        stageId: created.currentStageId,
        assigneeId: created.assigneeId,
      },
      remarks: initialApprovalOverrideRemarks,
      ipAddress,
    });

    const ids: string[] = [];
    if (created.assigneeId && created.assigneeId !== creatorId) {
      const createdIds = await createNotificationsInTx(tx, [
        {
          organizationId,
          userId: created.assigneeId,
          type: NotificationType.TASK_ASSIGNED,
          title: 'New Task Assigned',
          message: `You have been assigned to "${created.title}".`,
          entityType: 'Task',
          entityId: created.id,
        },
      ]);
      ids.push(...createdIds);
    }

    return { task: created, notificationIds: ids };
  });

  triggerPushDispatch(notificationIds);
  return task;
}

export async function updateTask(
  taskId: string,
  organizationId: string,
  actorId: string,
  role: UserRole,
  input: UpdateTaskInput,
  ipAddress?: string
) {
  const existing = await prisma.task.findFirst({
    where: { id: taskId, organizationId },
    include: {
      currentStage: true,
      workflow: {
        include: {
          stages: { orderBy: { orderIndex: 'asc' } },
        },
      },
    },
  });
  if (!existing) {
    throw new AppError('Task not found', 404);
  }

  assertTaskAccess(actorId, role, existing);

  let targetStage = existing.currentStage;
  if (input.currentStageId && input.currentStageId !== existing.currentStageId) {
    const foundStage = await prisma.workflowStage.findFirst({
      where: {
        id: input.currentStageId,
        workflow: { organizationId },
      },
    });
    if (!foundStage) {
      throw new AppError('Target workflow stage not found', 404);
    }
    targetStage = foundStage;
  }

  if (input.projectId) {
    const project = await prisma.project.findFirst({
      where: { id: input.projectId, organizationId },
      select: { id: true },
    });
    if (!project) {
      throw new AppError('Project not found in organization', 404);
    }
  }

  if (input.assigneeId) {
    const assignee = await prisma.user.findFirst({
      where: { id: input.assigneeId, organizationId, isActive: true },
      select: { id: true },
    });
    if (!assignee) {
      throw new AppError('Assignee not found or inactive in organization', 404);
    }
  }

  const assigneeChanged =
    input.assigneeId !== undefined && input.assigneeId !== existing.assigneeId;
  const priorityChanged =
    input.priority !== undefined && input.priority !== existing.priority;
  const workflowChangeRequested =
    input.workflowId !== undefined && input.workflowId !== existing.workflowId;

  const { task, notificationIds } = await prisma.$transaction(async (tx) => {
    const [openBlockers, taskApprovals] = await Promise.all([
      tx.issue.count({
        where: {
          taskId,
          organizationId,
          status: { in: [IssueStatus.OPEN, IssueStatus.IN_PROGRESS] },
        },
      }),
      tx.approval.findMany({
        where: { taskId, organizationId },
        orderBy: { requestedAt: 'desc' },
        select: { id: true, stageId: true, status: true },
      }),
    ]);

    const hasPendingApprovalOnCurrentStage = taskApprovals.some(
      (a) => a.stageId === existing.currentStageId && a.status === ApprovalStatus.PENDING
    );
    const hasPendingApprovalOnTargetStage =
      targetStage.id !== existing.currentStageId &&
      taskApprovals.some(
        (a) => a.stageId === targetStage.id && a.status === ApprovalStatus.PENDING
      );

    // A stage is considered approved if its latest approval record is APPROVED.
    const latestApprovalByStage = new Map<string, ApprovalStatus>();
    for (const approval of taskApprovals) {
      if (!latestApprovalByStage.has(approval.stageId)) {
        latestApprovalByStage.set(approval.stageId, approval.status);
      }
    }
    const approvedStageIds = new Set<string>();
    for (const [stageId, status] of latestApprovalByStage.entries()) {
      if (status === ApprovalStatus.APPROVED) {
        approvedStageIds.add(stageId);
      }
    }

    const guardResult = evaluateTaskUpdateGuards({
      role,
      taskWorkflowId: existing.workflowId,
      workflowStages: existing.workflow.stages,
      currentStage: existing.currentStage,
      targetStage: targetStage.id !== existing.currentStageId ? targetStage : null,
      currentStatus: existing.status,
      requestedStatus: input.status,
      assigneeChanged,
      priorityChanged,
      workflowChangeRequested,
      hasOpenBlockers: openBlockers > 0,
      hasPendingApprovalOnCurrentStage,
      hasPendingApprovalOnTargetStage,
      approvedStageIds,
    });

    const updatedCount = await tx.task.updateMany({
      where: {
        id: taskId,
        organizationId,
        version: input.version,
      },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.projectId !== undefined ? { projectId: input.projectId } : {}),
        ...(input.currentStageId !== undefined ? { currentStageId: targetStage.id } : {}),
        ...(input.assigneeId !== undefined ? { assigneeId: input.assigneeId } : {}),
        ...(input.priority !== undefined ? { priority: input.priority } : {}),
        ...(input.dueDate !== undefined ? { dueDate: input.dueDate } : {}),
        ...(input.estimatedHours !== undefined ? { estimatedHours: input.estimatedHours } : {}),
        ...(input.actualHours !== undefined ? { actualHours: input.actualHours } : {}),
        ...(input.tags !== undefined ? { tags: input.tags } : {}),
        status: guardResult.effectiveStatus,
        version: { increment: 1 },
      },
    });

    if (updatedCount.count !== 1) {
      throw new AppError('Task was updated concurrently. Please refresh and retry.', 409);
    }

    if (guardResult.supersedePendingApprovals) {
      await tx.approval.updateMany({
        where: {
          taskId,
          organizationId,
          stageId: existing.currentStageId,
          status: ApprovalStatus.PENDING,
        },
        data: {
          status: ApprovalStatus.REJECTED,
          approverId: actorId,
          comments: guardResult.adminOverrideRemarks,
          actionedAt: new Date(),
        },
      });
    }

    const updatedTask = await tx.task.findFirst({
      where: { id: taskId, organizationId },
      select: taskSummarySelect,
    });
    if (!updatedTask) {
      throw new AppError('Task not found', 404);
    }

    const notifPayloads: Parameters<typeof createNotificationsInTx>[1] = [];

    if (guardResult.requiresApprovalRequest) {
      const existingPendingForStage = await tx.approval.findFirst({
        where: {
          taskId,
          organizationId,
          stageId: targetStage.id,
          status: ApprovalStatus.PENDING,
        },
        select: { id: true },
      });

      if (existingPendingForStage) {
        throw new AppError('An unresolved pending approval already exists for this stage', 409);
      }

      const approval = await tx.approval.create({
        data: {
          organizationId,
          taskId,
          stageId: targetStage.id,
          requesterId: actorId,
        },
      });

      await recordTaskActivity(tx, {
        organizationId,
        taskId,
        actorId,
        action: AuditAction.APPROVAL_REQUESTED,
        previousState: { stageId: existing.currentStageId, status: existing.status },
        newState: { stageId: targetStage.id, status: updatedTask.status, approvalId: approval.id },
        remarks: guardResult.adminOverrideRemarks,
        ipAddress,
      });

      const approvers = await tx.user.findMany({
        where: {
          organizationId,
          isActive: true,
          role: { in: [UserRole.ADMIN, UserRole.MANAGER] },
          id: { not: actorId },
        },
        select: { id: true },
      });

      for (const approver of approvers) {
        notifPayloads.push({
          organizationId,
          userId: approver.id,
          type: NotificationType.APPROVAL_REQUESTED,
          title: 'Approval Requested',
          message: `Task "${updatedTask.title}" moved to "${targetStage.name}" and awaits approval.`,
          entityType: 'Approval',
          entityId: approval.id,
        });
      }
    } else if (targetStage.id !== existing.currentStageId) {
      await recordTaskActivity(tx, {
        organizationId,
        taskId,
        actorId,
        action: AuditAction.STAGE_TRANSITION,
        previousState: { stageId: existing.currentStageId, status: existing.status },
        newState: { stageId: targetStage.id, status: updatedTask.status },
        remarks: guardResult.adminOverrideRemarks,
        ipAddress,
      });
    } else if (guardResult.effectiveStatus !== existing.status) {
      await recordTaskActivity(tx, {
        organizationId,
        taskId,
        actorId,
        action: AuditAction.STATUS_CHANGE,
        previousState: { status: existing.status },
        newState: { status: updatedTask.status },
        ipAddress,
      });
    } else if (assigneeChanged) {
      await recordTaskActivity(tx, {
        organizationId,
        taskId,
        actorId,
        action: AuditAction.ASSIGNEE_CHANGED,
        previousState: { assigneeId: existing.assigneeId },
        newState: { assigneeId: updatedTask.assigneeId },
        ipAddress,
      });
    } else if (priorityChanged) {
      await recordTaskActivity(tx, {
        organizationId,
        taskId,
        actorId,
        action: AuditAction.PRIORITY_CHANGED,
        previousState: { priority: existing.priority },
        newState: { priority: updatedTask.priority },
        ipAddress,
      });
    } else {
      await recordTaskActivity(tx, {
        organizationId,
        taskId,
        actorId,
        action: AuditAction.DETAILS_UPDATED,
        previousState: { title: existing.title },
        newState: { title: updatedTask.title },
        ipAddress,
      });
    }

    if (assigneeChanged && updatedTask.assigneeId && updatedTask.assigneeId !== actorId) {
      notifPayloads.push({
        organizationId,
        userId: updatedTask.assigneeId,
        type: NotificationType.TASK_ASSIGNED,
        title: 'Task Assigned',
        message: `You have been assigned to "${updatedTask.title}".`,
        entityType: 'Task',
        entityId: updatedTask.id,
      });
    }

    const createdNotifIds = await createNotificationsInTx(tx, notifPayloads);
    return { task: updatedTask, notificationIds: createdNotifIds };
  });

  triggerPushDispatch(notificationIds);
  return task;
}

export async function deleteTask(taskId: string, organizationId: string) {
  const storageKeys = await prisma.$transaction(async (tx) => {
    const attachments = await tx.taskAttachment.findMany({
      where: { taskId, organizationId },
      select: { storageKey: true },
    });

    const deleted = await tx.task.deleteMany({
      where: { id: taskId, organizationId },
    });

    if (deleted.count === 0) {
      throw new AppError('Task not found', 404);
    }

    return attachments.map((att) => att.storageKey);
  });

  for (const storageKey of storageKeys) {
    await removePrivateAttachment(storageKey).catch((err) => {
      console.error('[TaskDelete] Failed to remove private attachment:', err);
    });
  }

  return { deleted: true };
}

export async function addTaskAttachment(
  taskId: string,
  organizationId: string,
  actorId: string,
  role: UserRole,
  file: Express.Multer.File | undefined,
  ipAddress?: string
) {
  if (!file) {
    throw new AppError('Attachment file is required', 400);
  }

  const verifiedMime = validateAttachmentBuffer(file);

  const task = await prisma.task.findFirst({
    where: { id: taskId, organizationId },
    select: { id: true, assigneeId: true, creatorId: true },
  });
  if (!task) {
    throw new AppError('Task not found', 404);
  }

  assertTaskAccess(actorId, role, task);

  const ext = path.extname(file.originalname).toLowerCase();
  const safeOriginalName = path.basename(file.originalname).replace(/[^\w.\- ()]/g, '_').slice(0, 200);
  const storageKey = `${organizationId}/${crypto.randomUUID()}${ext}`;

  await savePrivateAttachment(storageKey, file.buffer);

  try {
    const attachment = await prisma.$transaction(async (tx) => {
      const created = await tx.taskAttachment.create({
        data: {
          organizationId,
          taskId,
          uploadedById: actorId,
          originalName: safeOriginalName || `attachment${ext}`,
          storageKey,
          mimeType: verifiedMime,
          sizeBytes: file.buffer.length,
        },
      });

      await recordTaskActivity(tx, {
        organizationId,
        taskId,
        actorId,
        action: AuditAction.ATTACHMENT_UPLOADED,
        newState: { attachmentId: created.id, originalName: created.originalName, mimeType: verifiedMime },
        ipAddress,
      });

      return created;
    });

    return attachment;
  } catch (error) {
    await removePrivateAttachment(storageKey).catch(() => undefined);
    throw error;
  }
}

export async function getTaskAttachmentForDownload(
  taskId: string,
  attachmentId: string,
  organizationId: string,
  userId: string,
  role: UserRole
) {
  const attachment = await prisma.taskAttachment.findFirst({
    where: {
      id: attachmentId,
      taskId,
      organizationId,
    },
    include: {
      task: {
        select: { assigneeId: true, creatorId: true },
      },
    },
  });

  if (!attachment) {
    throw new AppError('Attachment not found', 404);
  }

  assertTaskAccess(userId, role, attachment.task);
  const buffer = await readPrivateAttachment(attachment.storageKey);

  return {
    originalName: attachment.originalName,
    mimeType: attachment.mimeType,
    sizeBytes: attachment.sizeBytes,
    buffer,
  };
}
