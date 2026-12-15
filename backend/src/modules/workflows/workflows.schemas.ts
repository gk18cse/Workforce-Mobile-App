import { z } from 'zod';
import { paginationQuerySchema } from '../../utils/schemas';

export const listWorkflowsQuerySchema = paginationQuerySchema
  .extend({
    isActive: z.enum(['true', 'false']).optional(),
    departmentId: z.string().uuid().optional(),
    search: z.string().trim().max(100).optional(),
  })
  .strict();

const workflowStageInputSchema = z
  .object({
    id: z.string().uuid().optional(),
    name: z.string().trim().min(1, 'Stage name is required').max(80),
    description: z.string().trim().max(500).nullable().optional(),
    orderIndex: z.number().int().min(1).max(1000),
    color: z
      .string()
      .trim()
      .regex(/^#[0-9A-Fa-f]{6}$/, 'Color must be a 6-digit hex code')
      .optional()
      .default('#3B82F6'),
    isInitial: z.boolean().optional().default(false),
    isFinal: z.boolean().optional().default(false),
    requiresApproval: z.boolean().optional().default(false),
  })
  .strict();

export const createWorkflowSchema = z
  .object({
    name: z.string().trim().min(2, 'Workflow name must be at least 2 characters').max(120),
    description: z.string().trim().max(1000).nullable().optional(),
    departmentId: z.string().uuid().nullable().optional(),
    isActive: z.boolean().optional().default(true),
    isTemplate: z.boolean().optional().default(false),
    stages: z
      .array(workflowStageInputSchema)
      .min(1, 'Workflow must define at least one stage')
      .max(30),
  })
  .strict()
  .refine(
    (data) => {
      const indices = new Set(data.stages.map((s) => s.orderIndex));
      return indices.size === data.stages.length;
    },
    { message: 'Stage orderIndex values must be unique', path: ['stages'] }
  )
  .refine(
    (data) => data.stages.filter((s) => s.isInitial).length <= 1,
    { message: 'At most one stage can be marked as initial', path: ['stages'] }
  );

export const updateWorkflowSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    description: z.string().trim().max(1000).nullable().optional(),
    departmentId: z.string().uuid().nullable().optional(),
    isActive: z.boolean().optional(),
    isTemplate: z.boolean().optional(),
    stages: z.array(workflowStageInputSchema).min(1).max(30).optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided',
  })
  .refine(
    (data) => {
      if (!data.stages) return true;
      const indices = new Set(data.stages.map((s) => s.orderIndex));
      return indices.size === data.stages.length;
    },
    { message: 'Stage orderIndex values must be unique', path: ['stages'] }
  )
  .refine(
    (data) => !data.stages || data.stages.filter((s) => s.isInitial).length <= 1,
    { message: 'At most one stage can be marked as initial', path: ['stages'] }
  );

export const reorderStagesSchema = z
  .object({
    stageIds: z.array(z.string().uuid()).min(1, 'stageIds cannot be empty').max(30),
  })
  .strict()
  .refine((data) => new Set(data.stageIds).size === data.stageIds.length, {
    message: 'stageIds must not contain duplicates',
    path: ['stageIds'],
  });

export type ListWorkflowsQuery = z.infer<typeof listWorkflowsQuerySchema>;
export type CreateWorkflowInput = z.infer<typeof createWorkflowSchema>;
export type UpdateWorkflowInput = z.infer<typeof updateWorkflowSchema>;
export type ReorderStagesInput = z.infer<typeof reorderStagesSchema>;
