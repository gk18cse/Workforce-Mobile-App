import { AuditAction, Prisma } from '@prisma/client';

export interface AuditLogInput {
  organizationId: string;
  actorId?: string | null;
  entityType: string;
  entityId: string;
  action: AuditAction;
  previousState?: unknown;
  newState?: unknown;
  remarks?: string | null;
  ipAddress?: string | null;
}

export interface TaskActivityInput {
  organizationId: string;
  taskId: string;
  actorId: string;
  action: AuditAction;
  previousState?: unknown;
  newState?: unknown;
  remarks?: string | null;
  ipAddress?: string | null;
}

function serializeState(state: unknown): string | null {
  if (state === undefined || state === null) {
    return null;
  }
  if (typeof state === 'string') {
    return state;
  }
  return JSON.stringify(state);
}

export async function recordAuditLog(
  tx: Prisma.TransactionClient,
  input: AuditLogInput
): Promise<void> {
  await tx.auditLog.create({
    data: {
      organizationId: input.organizationId,
      actorId: input.actorId ?? null,
      entityType: input.entityType,
      entityId: input.entityId,
      action: input.action,
      previousState: serializeState(input.previousState),
      newState: serializeState(input.newState),
      remarks: input.remarks ?? null,
      ipAddress: input.ipAddress ?? null,
    },
  });
}

export async function recordTaskActivity(
  tx: Prisma.TransactionClient,
  input: TaskActivityInput
): Promise<void> {
  const previousState = serializeState(input.previousState);
  const newState = serializeState(input.newState);

  await tx.taskActivityLog.create({
    data: {
      organizationId: input.organizationId,
      taskId: input.taskId,
      actorId: input.actorId,
      action: input.action,
      previousState,
      newState,
      remarks: input.remarks ?? null,
      ipAddress: input.ipAddress ?? null,
    },
  });

  await tx.auditLog.create({
    data: {
      organizationId: input.organizationId,
      actorId: input.actorId,
      entityType: 'Task',
      entityId: input.taskId,
      action: input.action,
      previousState,
      newState,
      remarks: input.remarks ?? null,
      ipAddress: input.ipAddress ?? null,
    },
  });
}
