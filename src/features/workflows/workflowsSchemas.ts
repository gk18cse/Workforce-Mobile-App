import { z } from 'zod';

export const workflowStageInputSchema = z.object({
  id: z.string().uuid().optional(),
  name: z
    .string()
    .trim()
    .min(1, 'Stage name is required')
    .max(80, 'Stage name must be at most 80 characters'),
  description: z.string().trim().max(500).nullable().optional(),
  orderIndex: z.number().int().min(1).max(1000),
  color: z
    .string()
    .trim()
    .regex(/^#[0-9A-Fa-f]{6}$/, 'Stage color must be a 6-digit hex code'),
  isInitial: z.boolean(),
  isFinal: z.boolean(),
  requiresApproval: z.boolean(),
});

export const workflowFormSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Workflow name must be at least 2 characters')
      .max(120, 'Workflow name must be at most 120 characters'),
    description: z.string().trim().max(1000).optional(),
    departmentId: z.string().trim().optional(),
    isActive: z.boolean(),
    isTemplate: z.boolean(),
    stages: z
      .array(workflowStageInputSchema)
      .min(1, 'Workflow must define at least one stage')
      .max(30, 'Workflow supports at most 30 stages'),
  })
  .refine(
    (data) => {
      const indices = new Set(data.stages.map((s) => s.orderIndex));
      return indices.size === data.stages.length;
    },
    { message: 'Stage order values must be unique', path: ['stages'] }
  )
  .refine(
    (data) => data.stages.filter((s) => s.isInitial).length <= 1,
    { message: 'At most one stage can be marked as initial', path: ['stages'] }
  );

export type WorkflowFormValues = z.infer<typeof workflowFormSchema>;
