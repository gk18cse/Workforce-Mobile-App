import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { PrismaClient, UserRole } from '@prisma/client';

const prisma = new PrismaClient();

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to run development seed script in production.');
  }

  const seedPassword = process.env.DEV_SEED_PASSWORD;
  if (!seedPassword || seedPassword.length < 8) {
    throw new Error(
      'DEV_SEED_PASSWORD environment variable (min 8 chars) is required to run dev seed.'
    );
  }

  const passwordHash = await bcrypt.hash(seedPassword, 12);

  const organization = await prisma.organization.upsert({
    where: { slug: 'dev-workforce-org' },
    update: {},
    create: {
      name: 'Dev Workforce Organization',
      slug: 'dev-workforce-org',
      timezone: 'UTC',
    },
  });

  const engineeringDept = await prisma.department.upsert({
    where: {
      organizationId_name: {
        organizationId: organization.id,
        name: 'Engineering',
      },
    },
    update: {},
    create: {
      organizationId: organization.id,
      name: 'Engineering',
      code: 'ENG',
    },
  });

  const operationsDept = await prisma.department.upsert({
    where: {
      organizationId_name: {
        organizationId: organization.id,
        name: 'Operations',
      },
    },
    update: {},
    create: {
      organizationId: organization.id,
      name: 'Operations',
      code: 'OPS',
    },
  });

  await prisma.user.upsert({
    where: { email: 'admin@dev.local' },
    update: {},
    create: {
      organizationId: organization.id,
      departmentId: engineeringDept.id,
      email: 'admin@dev.local',
      passwordHash,
      firstName: 'Dev',
      lastName: 'Admin',
      role: UserRole.ADMIN,
      timezone: 'UTC',
    },
  });

  const manager = await prisma.user.upsert({
    where: { email: 'manager@dev.local' },
    update: {},
    create: {
      organizationId: organization.id,
      departmentId: operationsDept.id,
      email: 'manager@dev.local',
      passwordHash,
      firstName: 'Dev',
      lastName: 'Manager',
      role: UserRole.MANAGER,
      timezone: 'UTC',
    },
  });

  await prisma.department.update({
    where: { id: operationsDept.id },
    data: { managerId: manager.id },
  });

  await prisma.user.upsert({
    where: { email: 'employee@dev.local' },
    update: {},
    create: {
      organizationId: organization.id,
      departmentId: operationsDept.id,
      email: 'employee@dev.local',
      passwordHash,
      firstName: 'Dev',
      lastName: 'Employee',
      role: UserRole.EMPLOYEE,
      timezone: 'UTC',
    },
  });

  const existingWorkflow = await prisma.workflow.findFirst({
    where: { organizationId: organization.id, name: 'Standard Operational Flow' },
  });

  if (!existingWorkflow) {
    await prisma.workflow.create({
      data: {
        organizationId: organization.id,
        departmentId: operationsDept.id,
        name: 'Standard Operational Flow',
        description: 'Default 4-stage operational workflow with manager approval gate.',
        isTemplate: true,
        stages: {
          create: [
            { name: 'Backlog', orderIndex: 1, color: '#64748B', isInitial: true, requiresApproval: false },
            { name: 'In Execution', orderIndex: 2, color: '#3B82F6', requiresApproval: false },
            { name: 'Manager Approval', orderIndex: 3, color: '#F59E0B', requiresApproval: true },
            { name: 'Completed', orderIndex: 4, color: '#10B981', isFinal: true, requiresApproval: false },
          ],
        },
      },
    });
  }

  console.log('Development seed completed.');
}

main()
  .catch((error) => {
    console.error('Seed failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
