import { z } from 'zod';
import type { TaskPriority, TaskStatus } from '../../types/workforce';

export const TASK_PRIORITY_VALUES: readonly TaskPriority[] = [
  'LOW',
  'MEDIUM',
  'HIGH',
  'URGENT',
];

export const TASK_STATUS_VALUES: readonly TaskStatus[] = [
  'TODO',
  'IN_PROGRESS',
  'IN_REVIEW',
  'APPROVED',
  'COMPLETED',
  'BLOCKED',
  'CANCELLED',
];

export const EMPLOYEE_EDIT_STATUS_VALUES: readonly TaskStatus[] = [
  'TODO',
  'IN_PROGRESS',
  'IN_REVIEW',
  'COMPLETED',
  'BLOCKED',
  'CANCELLED',
];

export const MAX_ATTACHMENT_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

const EXPECTED_MIME_BY_EXTENSION: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain',
};

export const taskCreateSchema = z.object({
  title: z
    .string()
    .trim()
    .min(2, 'Task title must be at least 2 characters')
    .max(200, 'Task title must be at most 200 characters'),
  description: z.string().trim().max(5000, 'Description must be at most 5000 characters').optional(),
  projectId: z.string().trim().optional(),
  workflowId: z.string().trim().min(1, 'Workflow is required'),
  currentStageId: z.string().trim().optional(),
  assigneeId: z.string().trim().optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']),
  status: z.enum([
    'TODO',
    'IN_PROGRESS',
    'IN_REVIEW',
    'APPROVED',
    'COMPLETED',
    'BLOCKED',
    'CANCELLED',
  ]),
  dueDate: z.string().trim().optional(),
  estimatedHours: z
    .string()
    .trim()
    .optional()
    .refine(
      (val) => {
        if (!val) return true;
        const n = Number(val);
        return Number.isFinite(n) && n >= 0 && n <= 10000;
      },
      'Estimated hours must be between 0 and 10,000'
    ),
  tags: z.string().trim().max(255, 'Tags must be at most 255 characters').optional(),
});

export const taskEditSchema = z.object({
  title: z
    .string()
    .trim()
    .min(2, 'Task title must be at least 2 characters')
    .max(200, 'Task title must be at most 200 characters'),
  description: z.string().trim().max(5000, 'Description must be at most 5000 characters').optional(),
  projectId: z.string().trim().optional(),
  currentStageId: z.string().trim().optional(),
  assigneeId: z.string().trim().optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']),
  status: z.enum([
    'TODO',
    'IN_PROGRESS',
    'IN_REVIEW',
    'APPROVED',
    'COMPLETED',
    'BLOCKED',
    'CANCELLED',
  ]),
  dueDate: z.string().trim().optional(),
  estimatedHours: z
    .string()
    .trim()
    .optional()
    .refine(
      (val) => {
        if (!val) return true;
        const n = Number(val);
        return Number.isFinite(n) && n >= 0 && n <= 10000;
      },
      'Estimated hours must be between 0 and 10,000'
    ),
  actualHours: z
    .string()
    .trim()
    .optional()
    .refine(
      (val) => {
        if (!val) return true;
        const n = Number(val);
        return Number.isFinite(n) && n >= 0 && n <= 10000;
      },
      'Actual hours must be between 0 and 10,000'
    ),
  tags: z.string().trim().max(255, 'Tags must be at most 255 characters').optional(),
});

export function validateAttachmentFile(file: File | null | undefined): {
  valid: boolean;
  error?: string;
} {
  if (!file) {
    return { valid: false, error: 'Please select a file to upload.' };
  }

  if (file.size <= 0) {
    return { valid: false, error: 'Selected file is empty and cannot be uploaded.' };
  }

  if (file.size > MAX_ATTACHMENT_SIZE_BYTES) {
    return {
      valid: false,
      error: 'File exceeds the 5 MB maximum upload limit.',
    };
  }

  const lowerName = file.name.toLowerCase();
  const dotIndex = lowerName.lastIndexOf('.');
  const ext = dotIndex >= 0 ? lowerName.slice(dotIndex) : '';
  const expectedMime = EXPECTED_MIME_BY_EXTENSION[ext];

  if (!expectedMime) {
    return {
      valid: false,
      error: 'Unsupported file type. Allowed types: JPG, JPEG, PNG, PDF, TXT.',
    };
  }

  if (
    file.type &&
    file.type !== 'application/octet-stream' &&
    file.type !== expectedMime
  ) {
    return {
      valid: false,
      error: `File MIME type (${file.type}) does not match extension (${ext}).`,
    };
  }

  return { valid: true };
}
