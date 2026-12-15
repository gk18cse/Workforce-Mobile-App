import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/errorHandler';
import { getPaginationOffset } from '../../utils/schemas';
import {
  CreateDepartmentInput,
  ListDepartmentsQuery,
  UpdateDepartmentInput,
} from './departments.schemas';

const departmentSelect = {
  id: true,
  organizationId: true,
  name: true,
  code: true,
  managerId: true,
  createdAt: true,
  updatedAt: true,
  manager: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      email: true,
      role: true,
    },
  },
  _count: {
    select: {
      users: true,
      projects: true,
    },
  },
} satisfies Prisma.DepartmentSelect;

async function assertManagerInOrg(managerId: string, organizationId: string): Promise<void> {
  const user = await prisma.user.findFirst({
    where: { id: managerId, organizationId, isActive: true },
    select: { id: true },
  });
  if (!user) {
    throw new AppError('Manager not found or inactive in organization', 404);
  }
}

export async function listDepartments(organizationId: string, query: ListDepartmentsQuery) {
  const { skip, take } = getPaginationOffset(query.page, query.limit);

  const andFilters: Prisma.DepartmentWhereInput[] = [{ organizationId }];
  if (query.search) {
    andFilters.push({
      OR: [
        { name: { contains: query.search } },
        { code: { contains: query.search } },
      ],
    });
  }
  const where: Prisma.DepartmentWhereInput = { AND: andFilters };

  const [items, total] = await Promise.all([
    prisma.department.findMany({
      where,
      select: departmentSelect,
      orderBy: { name: 'asc' },
      skip,
      take,
    }),
    prisma.department.count({ where }),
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

export async function getDepartmentById(departmentId: string, organizationId: string) {
  const department = await prisma.department.findFirst({
    where: { id: departmentId, organizationId },
    select: departmentSelect,
  });

  if (!department) {
    throw new AppError('Department not found', 404);
  }

  return department;
}

export async function createDepartment(organizationId: string, input: CreateDepartmentInput) {
  if (input.managerId) {
    await assertManagerInOrg(input.managerId, organizationId);
  }

  const department = await prisma.department.create({
    data: {
      organizationId,
      name: input.name,
      code: input.code ?? null,
      managerId: input.managerId ?? null,
    },
    select: departmentSelect,
  });

  return department;
}

export async function updateDepartment(
  departmentId: string,
  organizationId: string,
  input: UpdateDepartmentInput
) {
  const existing = await prisma.department.findFirst({
    where: { id: departmentId, organizationId },
    select: { id: true },
  });
  if (!existing) {
    throw new AppError('Department not found', 404);
  }

  if (input.managerId) {
    await assertManagerInOrg(input.managerId, organizationId);
  }

  const department = await prisma.department.update({
    where: { id: departmentId },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.code !== undefined ? { code: input.code } : {}),
      ...(input.managerId !== undefined ? { managerId: input.managerId } : {}),
    },
    select: departmentSelect,
  });

  return department;
}

export async function deleteDepartment(departmentId: string, organizationId: string) {
  const deleted = await prisma.department.deleteMany({
    where: { id: departmentId, organizationId },
  });

  if (deleted.count === 0) {
    throw new AppError('Department not found', 404);
  }

  return { deleted: true };
}
