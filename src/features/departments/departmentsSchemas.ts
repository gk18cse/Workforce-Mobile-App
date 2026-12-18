import { z } from 'zod';

export const departmentFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Department name must be at least 2 characters')
    .max(100, 'Department name must be at most 100 characters'),
  code: z
    .string()
    .trim()
    .max(20, 'Department code must be at most 20 characters')
    .optional(),
  managerId: z.string().trim().optional(),
});

export type DepartmentFormValues = z.infer<typeof departmentFormSchema>;
