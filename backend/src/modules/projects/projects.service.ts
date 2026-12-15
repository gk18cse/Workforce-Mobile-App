import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/errorHandler';
import { getPaginationOffset } from '../../utils/schemas';
import {
  CreateProjectInput,
  ListProjectsQuery,
  UpdateProjectInput,
} from './projects.schemas';

const projectSelect = {
  id: true,
  organizationId: true,
  departmentId: true,
  managerId: true,
  name: true,
  description: true,
  status: true,
  startDate: true,
  deadline: true,
  createdAt: true,
  updatedAt: true,
  department: {
    select: { id: true, name: true, code: true },
  },
  manager: {
    select: { id: true, firstName: true, lastName: true, email: true, role: true },
  },
  _count: {
    select: { tasks: true },
  },
} satisfies Prisma.ProjectSelect;

async function assertOrgRefs(
  organizationId: string,
  departmentId?: string | null,
  managerId?: string | null
): Promise<void> {
  if (departmentId) {
    const dept = await prisma.department.findFirst({
      where: { id: departmentId, organizationId },
      select: { id: true },
    });
    if (!dept) {
      throw new AppError('Department not found in organization', 404);
    }
  }

  if (managerId) {
    const mgr = await prisma.user.findFirst({
      where: { id: managerId, organizationId, isActive: true },
      select: { id: true },
    });
    if (!mgr) {
      throw new AppError('Project manager not found or inactive in organization', 404);
    }
  }
}

export async function listProjects(organizationId: string, query: ListProjectsQuery) {
  const { skip, take } = getPaginationOffset(query.page, query.limit);

  const andFilters: Prisma.ProjectWhereInput[] = [{ organizationId }];
  if (query.status) {
    andFilters.push({ status: query.status });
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

  const where: Prisma.ProjectWhereInput = { AND: andFilters };

  const [items, total] = await Promise.all([
    prisma.project.findMany({
      where,
      select: projectSelect,
      orderBy: [{ createdAt: 'desc' }],
      skip,
      take,
    }),
    prisma.project.count({ where }),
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

export async function getProjectById(projectId: string, organizationId: string) {
  const project = await prisma.project.findFirst({
    where: { id: projectId, organizationId },
    select: projectSelect,
  });

  if (!project) {
    throw new AppError('Project not found', 404);
  }

  return project;
}

export async function createProject(organizationId: string, input: CreateProjectInput) {
  await assertOrgRefs(organizationId, input.departmentId, input.managerId);

  const project = await prisma.project.create({
    data: {
      organizationId,
      departmentId: input.departmentId ?? null,
      managerId: input.managerId ?? null,
      name: input.name,
      description: input.description ?? null,
      status: input.status,
      startDate: input.startDate ?? null,
      deadline: input.deadline ?? null,
    },
    select: projectSelect,
  });

  return project;
}

export async function updateProject(
  projectId: string,
  organizationId: string,
  input: UpdateProjectInput
) {
  const existing = await prisma.project.findFirst({
    where: { id: projectId, organizationId },
    select: { id: true, startDate: true, deadline: true },
  });
  if (!existing) {
    throw new AppError('Project not found', 404);
  }

  const effectiveStart = input.startDate !== undefined ? input.startDate : existing.startDate;
  const effectiveDeadline = input.deadline !== undefined ? input.deadline : existing.deadline;
  if (effectiveStart && effectiveDeadline && effectiveDeadline < effectiveStart) {
    throw new AppError('Deadline cannot be earlier than start date', 400);
  }

  await assertOrgRefs(organizationId, input.departmentId, input.managerId);

  const project = await prisma.project.update({
    where: { id: projectId },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.departmentId !== undefined ? { departmentId: input.departmentId } : {}),
      ...(input.managerId !== undefined ? { managerId: input.managerId } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.startDate !== undefined ? { startDate: input.startDate } : {}),
      ...(input.deadline !== undefined ? { deadline: input.deadline } : {}),
    },
    select: projectSelect,
  });

  return project;
}

export async function deleteProject(projectId: string, organizationId: string) {
  const deleted = await prisma.project.deleteMany({
    where: { id: projectId, organizationId },
  });

  if (deleted.count === 0) {
    throw new AppError('Project not found', 404);
  }

  return { deleted: true };
}
