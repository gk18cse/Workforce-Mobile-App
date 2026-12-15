import { TaskStatus, UserRole, WorkflowStage } from '@prisma/client';
import { AppError } from '../../middleware/errorHandler';

export interface TaskOwnershipTarget {
  assigneeId: string | null;
  creatorId: string;
}

export function assertTaskAccess(
  userId: string,
  role: UserRole,
  task: TaskOwnershipTarget
): void {
  if (role === UserRole.EMPLOYEE && task.assigneeId !== userId && task.creatorId !== userId) {
    throw new AppError('You do not have permission to access this task', 403);
  }
}

export interface TaskUpdateGuardInput {
  role: UserRole;
  taskWorkflowId: string;
  workflowStages: WorkflowStage[];
  currentStage: WorkflowStage;
  targetStage: WorkflowStage | null;
  currentStatus: TaskStatus;
  requestedStatus?: TaskStatus;
  assigneeChanged: boolean;
  priorityChanged: boolean;
  workflowChangeRequested: boolean;
  hasOpenBlockers: boolean;
  hasPendingApprovalOnCurrentStage: boolean;
  hasPendingApprovalOnTargetStage: boolean;
  approvedStageIds: ReadonlySet<string>;
}

export interface TaskUpdateGuardResult {
  effectiveStatus: TaskStatus;
  requiresApprovalRequest: boolean;
  adminOverrideRemarks: string | null;
  supersedePendingApprovals: boolean;
}

export function evaluateTaskUpdateGuards(input: TaskUpdateGuardInput): TaskUpdateGuardResult {
  if (input.role === UserRole.EMPLOYEE) {
    if (input.assigneeChanged) {
      throw new AppError('Employees cannot reassign tasks', 403);
    }
    if (input.priorityChanged) {
      throw new AppError('Employees cannot modify task priority', 403);
    }
    if (input.workflowChangeRequested) {
      throw new AppError('Employees cannot change task workflow', 403);
    }
    if (input.requestedStatus === TaskStatus.APPROVED) {
      throw new AppError('Employees cannot mark tasks as approved directly', 403);
    }
  }

  if (input.workflowChangeRequested) {
    throw new AppError('Task workflow cannot be changed after creation', 400);
  }

  const stageChanged =
    input.targetStage !== null && input.targetStage.id !== input.currentStage.id;

  if (input.targetStage && input.targetStage.workflowId !== input.taskWorkflowId) {
    throw new AppError('Target stage does not belong to the task workflow', 400);
  }

  if (input.hasOpenBlockers) {
    if (
      input.requestedStatus === TaskStatus.COMPLETED ||
      input.requestedStatus === TaskStatus.APPROVED
    ) {
      throw new AppError('Cannot complete or approve a task while open blocker issues exist', 409);
    }
    if (
      input.currentStatus === TaskStatus.BLOCKED &&
      input.requestedStatus !== undefined &&
      input.requestedStatus !== TaskStatus.BLOCKED
    ) {
      throw new AppError(
        'Cannot transition a blocked task out of BLOCKED while open blocker issues exist',
        409
      );
    }
  }

  const activeStage = stageChanged && input.targetStage ? input.targetStage : input.currentStage;
  let adminOverrideRemarks: string | null = null;
  let supersedePendingApprovals = false;

  if (stageChanged && input.targetStage) {
    if (input.hasPendingApprovalOnTargetStage) {
      throw new AppError('An unresolved pending approval already exists for this stage', 409);
    }

    const movingForward = input.targetStage.orderIndex > input.currentStage.orderIndex;

    if (input.hasPendingApprovalOnCurrentStage) {
      if (input.role === UserRole.EMPLOYEE) {
        throw new AppError(
          'Cannot leave stage while an approval request is pending',
          403
        );
      }
      adminOverrideRemarks = `Manager/Admin stage override from pending approval stage "${input.currentStage.name}" to "${input.targetStage.name}"`;
      supersedePendingApprovals = true;
    }

    if (
      movingForward &&
      input.currentStage.requiresApproval &&
      !input.approvedStageIds.has(input.currentStage.id)
    ) {
      if (input.role === UserRole.EMPLOYEE) {
        throw new AppError(
          `Stage "${input.currentStage.name}" requires approval before advancing`,
          403
        );
      }
      adminOverrideRemarks =
        adminOverrideRemarks ??
        `Manager/Admin override bypassing approval gate on stage "${input.currentStage.name}"`;
    }

    if (movingForward) {
      const skippedRequiredStages = input.workflowStages.filter(
        (stage) =>
          stage.orderIndex > input.currentStage.orderIndex &&
          stage.orderIndex < input.targetStage!.orderIndex &&
          stage.requiresApproval &&
          !input.approvedStageIds.has(stage.id)
      );

      if (skippedRequiredStages.length > 0) {
        if (input.role === UserRole.EMPLOYEE) {
          throw new AppError(
            `Cannot skip approval-required stage "${skippedRequiredStages[0].name}"`,
            403
          );
        }
        adminOverrideRemarks =
          adminOverrideRemarks ??
          `Manager/Admin override skipping approval stage "${skippedRequiredStages[0].name}"`;
      }
    }
  } else if (
    input.hasPendingApprovalOnCurrentStage &&
    input.role === UserRole.EMPLOYEE &&
    input.requestedStatus !== undefined &&
    input.requestedStatus !== TaskStatus.IN_REVIEW &&
    input.requestedStatus !== TaskStatus.BLOCKED
  ) {
    throw new AppError('Cannot change task status while an approval request is pending', 403);
  }

  if (
    activeStage.requiresApproval &&
    !input.approvedStageIds.has(activeStage.id) &&
    (input.requestedStatus === TaskStatus.COMPLETED || input.requestedStatus === TaskStatus.APPROVED)
  ) {
    throw new AppError(
      'Cannot complete or approve a task in a stage that requires approval without approval processing',
      403
    );
  }

  if (input.role === UserRole.EMPLOYEE && input.requestedStatus === TaskStatus.COMPLETED) {
    const unapprovedPriorGate = input.workflowStages.find(
      (stage) =>
        stage.orderIndex <= activeStage.orderIndex &&
        stage.requiresApproval &&
        !input.approvedStageIds.has(stage.id)
    );
    if (unapprovedPriorGate) {
      throw new AppError(
        `Cannot complete task before required approval stage "${unapprovedPriorGate.name}" is approved`,
        403
      );
    }
  }

  if (
    stageChanged &&
    input.targetStage?.requiresApproval &&
    !input.approvedStageIds.has(input.targetStage.id)
  ) {
    return {
      effectiveStatus: TaskStatus.IN_REVIEW,
      requiresApprovalRequest: true,
      adminOverrideRemarks,
      supersedePendingApprovals,
    };
  }

  return {
    effectiveStatus: input.requestedStatus ?? input.currentStatus,
    requiresApprovalRequest: false,
    adminOverrideRemarks,
    supersedePendingApprovals,
  };
}
