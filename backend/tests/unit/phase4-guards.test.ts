import { TaskStatus, UserRole, WorkflowStage } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import {
  detectMagicMime,
  MAX_ATTACHMENT_SIZE_BYTES,
  resolveSafeAttachmentPath,
  validateAttachmentBuffer,
} from '../../src/middleware/upload';
import {
  calculateDurationMinutes,
  getLocalDayBoundsUtc,
} from '../../src/modules/attendance/attendance.utils';
import { calendarEventsQuerySchema } from '../../src/modules/calendar/calendar.schemas';
import { updateWorkflowSchema } from '../../src/modules/workflows/workflows.schemas';
import {
  assertTaskAccess,
  evaluateTaskUpdateGuards,
} from '../../src/modules/tasks/tasks.guards';
import { safeHttpUrlSchema } from '../../src/utils/schemas';

function makeStage(overrides: Partial<WorkflowStage> = {}): WorkflowStage {
  return {
    id: 'stage-1',
    workflowId: 'wf-1',
    name: 'Stage',
    description: null,
    orderIndex: 1,
    color: '#3B82F6',
    isInitial: false,
    isFinal: false,
    requiresApproval: false,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

describe('Phase 4 Unit Tests — Attendance, Task Guards & File Upload Validation', () => {
  describe('Attendance duration & timezone logic', () => {
    it('calculates rounded duration in minutes and rejects negative intervals', () => {
      const checkIn = new Date('2026-12-15T09:00:00.000Z');
      const checkOut = new Date('2026-12-15T17:30:00.000Z');
      expect(calculateDurationMinutes(checkIn, checkOut)).toBe(510);

      expect(calculateDurationMinutes(checkIn, checkIn)).toBe(0);

      expect(() =>
        calculateDurationMinutes(checkOut, checkIn)
      ).toThrow(/earlier than check-in/i);
    });

    it('computes accurate local-day UTC bounds for positive, negative, and UTC timezones', () => {
      const ref = new Date('2026-12-15T20:00:00.000Z');
      const ist = getLocalDayBoundsUtc(ref, 'Asia/Kolkata');
      expect(ist.localDate).toBe('2026-12-16');
      expect(ist.startUtc.toISOString()).toBe('2026-12-15T18:30:00.000Z');
      expect(ist.endUtc.toISOString()).toBe('2026-12-16T18:30:00.000Z');

      const refNy = new Date('2026-12-15T03:00:00.000Z');
      const ny = getLocalDayBoundsUtc(refNy, 'America/New_York');
      expect(ny.localDate).toBe('2026-12-14');
      expect(ny.startUtc.toISOString()).toBe('2026-12-14T05:00:00.000Z');
      expect(ny.endUtc.toISOString()).toBe('2026-12-15T05:00:00.000Z');

      const fallback = getLocalDayBoundsUtc(ref, 'Invalid/Timezone');
      expect(fallback.timezone).toBe('UTC');
      expect(fallback.localDate).toBe('2026-12-15');
    });
  });

  describe('Task state-machine & RBAC guards', () => {
    it('enforces task ownership for EMPLOYEE while allowing ADMIN/MANAGER', () => {
      const task = { assigneeId: 'user-a', creatorId: 'user-b' };

      expect(() => assertTaskAccess('user-c', UserRole.EMPLOYEE, task)).toThrow(/permission/i);
      expect(() => assertTaskAccess('user-a', UserRole.EMPLOYEE, task)).not.toThrow();
      expect(() => assertTaskAccess('user-b', UserRole.EMPLOYEE, task)).not.toThrow();
      expect(() => assertTaskAccess('user-c', UserRole.MANAGER, task)).not.toThrow();
    });

    it('blocks EMPLOYEE from changing assignee, priority, workflow, or setting APPROVED', () => {
      const stage = makeStage();
      const base = {
        role: UserRole.EMPLOYEE,
        taskWorkflowId: 'wf-1',
        workflowStages: [stage],
        currentStage: stage,
        targetStage: null,
        currentStatus: TaskStatus.TODO,
        assigneeChanged: false,
        priorityChanged: false,
        workflowChangeRequested: false,
        hasOpenBlockers: false,
        hasPendingApprovalOnCurrentStage: false,
        hasPendingApprovalOnTargetStage: false,
        approvedStageIds: new Set<string>(),
      };

      expect(() =>
        evaluateTaskUpdateGuards({ ...base, assigneeChanged: true })
      ).toThrow(/reassign/i);

      expect(() =>
        evaluateTaskUpdateGuards({ ...base, priorityChanged: true })
      ).toThrow(/priority/i);

      expect(() =>
        evaluateTaskUpdateGuards({ ...base, requestedStatus: TaskStatus.APPROVED })
      ).toThrow(/approved/i);
    });

    it('prevents bypassing requiresApproval stages via skipping, escaping pending approvals, or direct completion', () => {
      const s1 = makeStage({ id: 's1', name: 'Backlog', orderIndex: 1, isInitial: true, requiresApproval: false });
      const s2 = makeStage({ id: 's2', name: 'Review', orderIndex: 2, requiresApproval: true });
      const s3 = makeStage({ id: 's3', name: 'Done', orderIndex: 3, isFinal: true, requiresApproval: false });
      const stages = [s1, s2, s3];

      const base = {
        role: UserRole.EMPLOYEE,
        taskWorkflowId: 'wf-1',
        workflowStages: stages,
        currentStage: s1,
        targetStage: null as WorkflowStage | null,
        currentStatus: TaskStatus.IN_PROGRESS,
        assigneeChanged: false,
        priorityChanged: false,
        workflowChangeRequested: false,
        hasOpenBlockers: false,
        hasPendingApprovalOnCurrentStage: false,
        hasPendingApprovalOnTargetStage: false,
        approvedStageIds: new Set<string>(),
      };

      // Skipping s2 directly to s3
      expect(() =>
        evaluateTaskUpdateGuards({
          ...base,
          targetStage: s3,
          requestedStatus: TaskStatus.COMPLETED,
        })
      ).toThrow(/skip approval-required stage/i);

      // Leaving s2 while PENDING approval exists
      expect(() =>
        evaluateTaskUpdateGuards({
          ...base,
          currentStage: s2,
          currentStatus: TaskStatus.IN_REVIEW,
          targetStage: s3,
          hasPendingApprovalOnCurrentStage: true,
        })
      ).toThrow(/approval request is pending/i);

      // Leaving s2 forward when unapproved
      expect(() =>
        evaluateTaskUpdateGuards({
          ...base,
          currentStage: s2,
          targetStage: s3,
        })
      ).toThrow(/requires approval before advancing/i);

      // Moving from s1 into s2 triggers IN_REVIEW + PENDING approval
      const transition = evaluateTaskUpdateGuards({
        ...base,
        targetStage: s2,
      });
      expect(transition.effectiveStatus).toBe(TaskStatus.IN_REVIEW);
      expect(transition.requiresApprovalRequest).toBe(true);

      // After s2 is APPROVED, advancing to s3 COMPLETED succeeds
      const postApproval = evaluateTaskUpdateGuards({
        ...base,
        currentStage: s2,
        targetStage: s3,
        requestedStatus: TaskStatus.COMPLETED,
        approvedStageIds: new Set(['s2']),
      });
      expect(postApproval.effectiveStatus).toBe(TaskStatus.COMPLETED);
      expect(postApproval.requiresApprovalRequest).toBe(false);

      // Manager override is explicit and flagged for audit + superseding pending approvals
      const mgrOverride = evaluateTaskUpdateGuards({
        ...base,
        role: UserRole.MANAGER,
        currentStage: s2,
        currentStatus: TaskStatus.IN_REVIEW,
        targetStage: s3,
        hasPendingApprovalOnCurrentStage: true,
      });
      expect(mgrOverride.supersedePendingApprovals).toBe(true);
      expect(mgrOverride.adminOverrideRemarks).toMatch(/override/i);
    });

    it('rejects cross-workflow stage transitions, duplicate pending stage entry, and blocker bypasses', () => {
      const stage = makeStage({ id: 's1', workflowId: 'wf-1' });
      const s2 = makeStage({ id: 's2', workflowId: 'wf-1', orderIndex: 2, requiresApproval: true });
      const foreignStage = makeStage({ id: 's9', workflowId: 'wf-other' });

      const base = {
        role: UserRole.ADMIN,
        taskWorkflowId: 'wf-1',
        workflowStages: [stage, s2],
        currentStage: stage,
        targetStage: null as WorkflowStage | null,
        currentStatus: TaskStatus.TODO,
        assigneeChanged: false,
        priorityChanged: false,
        workflowChangeRequested: false,
        hasOpenBlockers: false,
        hasPendingApprovalOnCurrentStage: false,
        hasPendingApprovalOnTargetStage: false,
        approvedStageIds: new Set<string>(),
      };

      expect(() =>
        evaluateTaskUpdateGuards({ ...base, targetStage: foreignStage })
      ).toThrow(/workflow/i);

      expect(() =>
        evaluateTaskUpdateGuards({
          ...base,
          targetStage: s2,
          hasPendingApprovalOnTargetStage: true,
        })
      ).toThrow(/pending approval already exists/i);

      expect(() =>
        evaluateTaskUpdateGuards({
          ...base,
          role: UserRole.MANAGER,
          currentStatus: TaskStatus.BLOCKED,
          requestedStatus: TaskStatus.COMPLETED,
          hasOpenBlockers: true,
        })
      ).toThrow(/blocker/i);

      expect(() =>
        evaluateTaskUpdateGuards({
          ...base,
          role: UserRole.MANAGER,
          currentStatus: TaskStatus.BLOCKED,
          requestedStatus: TaskStatus.IN_PROGRESS,
          hasOpenBlockers: true,
        })
      ).toThrow(/BLOCKED/i);
    });
  });

  describe('Attachment magic-byte, size, and path-safety validation', () => {
    function makeMulterFile(
      buffer: Buffer,
      originalname: string,
      mimetype: string
    ): Express.Multer.File {
      return {
        fieldname: 'file',
        originalname,
        encoding: '7bit',
        mimetype,
        size: buffer.length,
        buffer,
        destination: '',
        filename: '',
        path: '',
        stream: undefined as unknown as Express.Multer.File['stream'],
      };
    }

    it('accepts valid PNG, JPEG, PDF, and UTF-8 TXT files', () => {
      const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
      const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
      const pdf = Buffer.from('%PDF-1.7\n1 0 obj\n', 'utf8');
      const txt = Buffer.from('Workforce task notes\nLine 2', 'utf8');

      expect(validateAttachmentBuffer(makeMulterFile(png, 'img.png', 'image/png'))).toBe('image/png');
      expect(validateAttachmentBuffer(makeMulterFile(jpg, 'photo.jpg', 'image/jpeg'))).toBe('image/jpeg');
      expect(validateAttachmentBuffer(makeMulterFile(pdf, 'doc.pdf', 'application/pdf'))).toBe('application/pdf');
      expect(validateAttachmentBuffer(makeMulterFile(txt, 'note.txt', 'text/plain'))).toBe('text/plain');
    });

    it('rejects spoofed extensions, binary .txt files, oversized files, and path traversal', () => {
      const fakePng = Buffer.from('<html><script>alert(1)</script></html>', 'utf8');
      expect(() =>
        validateAttachmentBuffer(makeMulterFile(fakePng, 'evil.png', 'image/png'))
      ).toThrow(/unsupported or invalid/i);

      const binaryTxt = Buffer.from([0x41, 0x00, 0x42]);
      expect(detectMagicMime(binaryTxt, 'bad.txt')).toBeNull();

      const oversized = Buffer.alloc(MAX_ATTACHMENT_SIZE_BYTES + 1, 0x41);
      expect(() =>
        validateAttachmentBuffer(makeMulterFile(oversized, 'huge.txt', 'text/plain'))
      ).toThrow(/5 MB/i);

      expect(() => resolveSafeAttachmentPath('../../etc/passwd')).toThrow(/invalid attachment/i);
      expect(() => resolveSafeAttachmentPath('org/../../escape.txt')).toThrow(/invalid attachment/i);
      expect(() => resolveSafeAttachmentPath('/etc/passwd')).toThrow(/invalid attachment/i);
    });
  });

  describe('URL, calendar, and workflow update schema validation', () => {
    it('restricts URLs to HTTP/HTTPS (and HTTPS only in production)', () => {
      expect(safeHttpUrlSchema.safeParse('https://cdn.example.com/logo.png').success).toBe(true);
      expect(safeHttpUrlSchema.safeParse('javascript:alert(1)').success).toBe(false);
      expect(safeHttpUrlSchema.safeParse('data:text/html,<script>').success).toBe(false);
      expect(safeHttpUrlSchema.safeParse('ftp://files.example.com/a.png').success).toBe(false);

      const prevEnv = process.env.NODE_ENV;
      process.env.NODE_ENV = 'production';
      try {
        expect(safeHttpUrlSchema.safeParse('http://cdn.example.com/logo.png').success).toBe(false);
        expect(safeHttpUrlSchema.safeParse('https://cdn.example.com/logo.png').success).toBe(true);
      } finally {
        process.env.NODE_ENV = prevEnv;
      }
    });

    it('validates calendar date range bounds and strict query fields', () => {
      expect(
        calendarEventsQuerySchema.safeParse({
          startDate: '2026-12-20',
          endDate: '2026-12-10',
        }).success
      ).toBe(false);

      expect(
        calendarEventsQuerySchema.safeParse({
          startDate: '2026-01-01',
          endDate: '2026-12-31',
        }).success
      ).toBe(false);

      expect(
        calendarEventsQuerySchema.safeParse({
          startDate: '2026-12-01',
          endDate: '2026-12-31',
          extraField: 'reject-me',
        }).success
      ).toBe(false);
    });

    it('rejects multiple initial stages on workflow update', () => {
      const result = updateWorkflowSchema.safeParse({
        stages: [
          { name: 'S1', orderIndex: 1, isInitial: true },
          { name: 'S2', orderIndex: 2, isInitial: true },
        ],
      });
      expect(result.success).toBe(false);
    });
  });
});
