import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/errorHandler';
import { getPaginationOffset } from '../../utils/schemas';
import {
  CreateWorkflowInput,
  ListWorkflowsQuery,
  ReorderStagesInput,
  UpdateWorkflowInput,
} from './workflows.schemas';

const workflowSelect = {
  id: true,
  organizationId: true,
  departmentId: true,
  name: true,
  description: true,
  isActive: true,
  isTemplate: true,
  createdAt: true,
  updatedAt: true,
  department: {
    select: { id: true, name: true, code: true },
  },
  stages: {
    orderBy: { orderIndex: 'asc' },
  },
  _count: {
    select: { tasks: true },
  },
} satisfies Prisma.WorkflowSelect;

async function assertDepartmentInOrg(departmentId: string, organizationId: string): Promise<void> {
  const dept = await prisma.department.findFirst({
    where: { id: departmentId, organizationId },
    select: { id: true },
  });
  if (!dept) {
    throw new AppError('Department not found in organization', 404);
  }
}

export async function listWorkflows(organizationId: string, query: ListWorkflowsQuery) {
  const { skip, take } = getPaginationOffset(query.page, query.limit);

  const andFilters: Prisma.WorkflowWhereInput[] = [{ organizationId }];
  if (query.isActive !== undefined) {
    andFilters.push({ isActive: query.isActive === 'true' });
  }
  if (query.departmentId) {
    andFilters.push({ departmentId: query.departmentId });
  }
  if (query.search) {
    andFilters.push({
      OR: [
        { name: { contains: query.search } },
        { description: { contains: query.search } },
      ],
    });
  }

  const where: Prisma.WorkflowWhereInput = { AND: andFilters };

  const [items, total] = await Promise.all([
    prisma.workflow.findMany({
      where,
      select: workflowSelect,
      orderBy: { createdAt: 'desc' },
      skip,
      take,
    }),
    prisma.workflow.count({ where }),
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

export async function getWorkflowById(workflowId: string, organizationId: string) {
  const workflow = await prisma.workflow.findFirst({
    where: { id: workflowId, organizationId },
    select: workflowSelect,
  });

  if (!workflow) {
    throw new AppError('Workflow not found', 404);
  }

  return workflow;
}

export async function createWorkflow(organizationId: string, input: CreateWorkflowInput) {
  if (input.departmentId) {
    await assertDepartmentInOrg(input.departmentId, organizationId);
  }

  const sortedStages = [...input.stages].sort((a, b) => a.orderIndex - b.orderIndex);
  const hasExplicitInitial = sortedStages.some((s) => s.isInitial);

  const workflow = await prisma.$transaction(async (tx) => {
    const created = await tx.workflow.create({
      data: {
        organizationId,
        departmentId: input.departmentId ?? null,
        name: input.name,
        description: input.description ?? null,
        isActive: input.isActive,
        isTemplate: input.isTemplate,
      },
      select: { id: true },
    });

    for (const [idx, stage] of sortedStages.entries()) {
      await tx.workflowStage.create({
        data: {
          workflowId: created.id,
          name: stage.name,
          description: stage.description ?? null,
          orderIndex: stage.orderIndex,
          color: stage.color,
          isInitial: hasExplicitInitial ? stage.isInitial : idx === 0,
          isFinal: stage.isFinal,
          requiresApproval: stage.requiresApproval,
        },
      });
    }

    const complete = await tx.workflow.findFirst({
      where: { id: created.id, organizationId },
      select: workflowSelect,
    });

    if (!complete) {
      throw new AppError('Workflow not found', 404);
    }

    return complete;
  });

  return workflow;
}

export async function updateWorkflow(
  workflowId: string,
  organizationId: string,
  input: UpdateWorkflowInput
) {
  const existing = await prisma.workflow.findFirst({
    where: { id: workflowId, organizationId },
    include: { stages: true },
  });
  if (!existing) {
    throw new AppError('Workflow not found', 404);
  }

  if (input.departmentId) {
    await assertDepartmentInOrg(input.departmentId, organizationId);
  }

  const workflow = await prisma.$transaction(async (tx) => {
    await tx.workflow.update({
      where: { id: workflowId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.departmentId !== undefined ? { departmentId: input.departmentId } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        ...(input.isTemplate !== undefined ? { isTemplate: input.isTemplate } : {}),
      },
    });

    if (input.stages) {
      const existingStageIds = new Set(existing.stages.map((s) => s.id));
      for (const stage of input.stages) {
        if (stage.id && !existingStageIds.has(stage.id)) {
          throw new AppError('Stage does not belong to this workflow', 400);
        }
      }

      // Offset existing stage orderIndex values first to avoid unique constraint collisions.
      for (let i = 0; i < existing.stages.length; i++) {
        await tx.workflowStage.update({
          where: { id: existing.stages[i].id },
          data: { orderIndex: 10000 + i },
        });
      }

      const incomingIds = new Set(input.stages.filter((s) => s.id).map((s) => s.id as string));
      const stagesToDelete = existing.stages
        .filter((s) => !incomingIds.has(s.id))
        .map((s) => s.id);

      if (stagesToDelete.length > 0) {
        const referencedCount = await tx.task.count({
          where: { currentStageId: { in: stagesToDelete } },
        });
        if (referencedCount > 0) {
          throw new AppError('Cannot remove stages currently referenced by tasks', 409);
        }
        await tx.workflowStage.deleteMany({
          where: { id: { in: stagesToDelete }, workflowId },
        });
      }

      for (const stage of input.stages) {
        if (stage.id) {
          await tx.workflowStage.update({
            where: { id: stage.id },
            data: {
              name: stage.name,
              description: stage.description ?? null,
              orderIndex: stage.orderIndex,
              color: stage.color,
              isInitial: stage.isInitial,
              isFinal: stage.isFinal,
              requiresApproval: stage.requiresApproval,
            },
          });
        } else {
          await tx.workflowStage.create({
            data: {
              workflowId,
              name: stage.name,
              description: stage.description ?? null,
              orderIndex: stage.orderIndex,
              color: stage.color,
              isInitial: stage.isInitial,
              isFinal: stage.isFinal,
              requiresApproval: stage.requiresApproval,
            },
          });
        }
      }
    }

    return tx.workflow.findFirst({
      where: { id: workflowId, organizationId },
      select: workflowSelect,
    });
  });

  return workflow;
}

export async function reorderWorkflowStages(
  workflowId: string,
  organizationId: string,
  input: ReorderStagesInput
) {
  const workflow = await prisma.workflow.findFirst({
    where: { id: workflowId, organizationId },
    include: { stages: true },
  });

  if (!workflow) {
    throw new AppError('Workflow not found', 404);
  }

  if (workflow.stages.length !== input.stageIds.length) {
    throw new AppError('stageIds must include every stage belonging to this workflow', 400);
  }

  const existingIds = new Set(workflow.stages.map((s) => s.id));
  for (const id of input.stageIds) {
    if (!existingIds.has(id)) {
      throw new AppError('Invalid stage ID for this workflow', 400);
    }
  }

  const updated = await prisma.$transaction(async (tx) => {
    for (let i = 0; i < input.stageIds.length; i++) {
      await tx.workflowStage.update({
        where: { id: input.stageIds[i] },
        data: { orderIndex: 10000 + i },
      });
    }

    for (let i = 0; i < input.stageIds.length; i++) {
      await tx.workflowStage.update({
        where: { id: input.stageIds[i] },
        data: { orderIndex: i + 1 },
      });
    }

    return tx.workflow.findFirst({
      where: { id: workflowId, organizationId },
      select: workflowSelect,
    });
  });

  return updated;
}

export async function deleteWorkflow(workflowId: string, organizationId: string) {
  const existing = await prisma.workflow.findFirst({
    where: { id: workflowId, organizationId },
    select: { id: true },
  });
  if (!existing) {
    throw new AppError('Workflow not found', 404);
  }

  const result = await prisma.$transaction(async (tx) => {
    const taskCount = await tx.task.count({
      where: { workflowId, organizationId },
    });

    if (taskCount > 0) {
      const deactivated = await tx.workflow.update({
        where: { id: workflowId },
        data: { isActive: false },
        select: workflowSelect,
      });
      return { softDeactivated: true, deleted: false, workflow: deactivated };
    }

    await tx.workflow.deleteMany({
      where: { id: workflowId, organizationId },
    });
    return { softDeactivated: false, deleted: true };
  });

  return result;
}
