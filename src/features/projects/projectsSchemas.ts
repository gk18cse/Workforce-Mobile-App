import { z } from 'zod';
import type { ProjectStatus } from '../../types/workforce';

export const PROJECT_STATUS_VALUES: readonly ProjectStatus[] = [
  'PLANNING',
  'ON_TRACK',
  'AT_RISK',
  'COMPLETED',
  'ARCHIVED',
];

export const projectFormSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Project name must be at least 2 characters')
      .max(120, 'Project name must be at most 120 characters'),
    description: z
      .string()
      .trim()
      .max(5000, 'Description must be at most 5000 characters')
      .optional(),
    departmentId: z.string().trim().optional(),
    managerId: z.string().trim().optional(),
    status: z.enum(['PLANNING', 'ON_TRACK', 'AT_RISK', 'COMPLETED', 'ARCHIVED']),
    startDate: z.string().trim().optional(),
    deadline: z.string().trim().optional(),
  })
  .refine(
    (data) => {
      if (!data.startDate || !data.deadline) return true;
      return new Date(data.deadline) >= new Date(data.startDate);
    },
    {
      message: 'Deadline cannot be earlier than start date',
      path: ['deadline'],
    }
  );

export type ProjectFormValues = z.infer<typeof projectFormSchema>;
