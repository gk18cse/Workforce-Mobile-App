import type { UserRole } from './auth';

export type TaskStatus =
  | 'TODO'
  | 'IN_PROGRESS'
  | 'IN_REVIEW'
  | 'BLOCKED'
  | 'APPROVED'
  | 'COMPLETED'
  | 'CANCELLED';

export type TaskPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';

export type ProjectStatus = 'PLANNING' | 'ON_TRACK' | 'AT_RISK' | 'COMPLETED' | 'ARCHIVED';

export type IssuePriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export type IssueStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';

export type ApprovalStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface PaginatedList<T> {
  items: T[];
  pagination: PaginationMeta;
}

export interface ActorSummary {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  role: UserRole;
}

export interface DashboardAnalytics {
  role: UserRole;
  totalTasks: number;
  overdueTasks: number;
  tasksByStatus: Record<string, number>;
  tasksByPriority: Record<string, number>;
  openIssuesCount: number;
  pendingApprovalsCount: number;
  unreadNotifications: number;
  totalProjectsCount: number;
  myAttendanceToday: {
    minutesLogged: number;
    isCheckedIn: boolean;
  };
  activeUsersCount?: number;
  totalDepartmentsCount?: number;
  activeCheckInsCount?: number;
}

export interface AnalyticsReportsData {
  range: {
    startDate: string;
    endDate: string;
  };
  tasksByStatus: Array<{ status: TaskStatus; count: number }>;
  tasksByPriority: Array<{ priority: TaskPriority; count: number }>;
  issuesByStatus: Array<{ status: IssueStatus; count: number }>;
  approvalsByStatus: Array<{ status: ApprovalStatus; count: number }>;
  projectsByStatus: Array<{ status: ProjectStatus; count: number }>;
  attendanceSummary: {
    completedSessions: number;
    totalMinutes: number;
    totalHours: number;
  };
}

export interface TaskSummary {
  id: string;
  organizationId: string;
  projectId: string | null;
  workflowId: string;
  currentStageId: string | null;
  assigneeId: string | null;
  creatorId: string;
  title: string;
  description: string | null;
  priority: TaskPriority;
  status: TaskStatus;
  dueDate: string | null;
  estimatedHours: number | null;
  actualHours: number | null;
  tags: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  project: { id: string; name: string; status: ProjectStatus } | null;
  currentStage: {
    id: string;
    name: string;
    orderIndex: number;
    color: string | null;
    isInitial: boolean;
    isFinal: boolean;
    requiresApproval: boolean;
  } | null;
  assignee: ActorSummary | null;
  creator: ActorSummary;
  _count: {
    attachments: number;
    issues: number;
    approvals: number;
  };
}

export interface ProjectSummary {
  id: string;
  organizationId: string;
  departmentId: string | null;
  managerId: string | null;
  name: string;
  description: string | null;
  status: ProjectStatus;
  startDate: string | null;
  deadline: string | null;
  createdAt: string;
  updatedAt: string;
  department: { id: string; name: string; code: string | null } | null;
  manager: ActorSummary | null;
  _count: {
    tasks: number;
  };
}

export interface DepartmentSummaryItem {
  id: string;
  organizationId: string;
  name: string;
  code: string | null;
  managerId: string | null;
  createdAt: string;
  updatedAt: string;
  manager: ActorSummary | null;
  _count: {
    users: number;
    projects: number;
  };
}

export interface OrganizationUserSummary {
  id: string;
  organizationId: string;
  departmentId: string | null;
  email: string;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
  role: UserRole;
  timezone: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  department: {
    id: string;
    name: string;
    code: string | null;
  } | null;
}

export interface ApprovalItem {
  id: string;
  organizationId: string;
  taskId: string;
  stageId: string;
  requesterId: string;
  approverId: string | null;
  status: ApprovalStatus;
  comments: string | null;
  requestedAt: string;
  actionedAt: string | null;
  createdAt: string;
  updatedAt: string;
  task: {
    id: string;
    title: string;
    status: TaskStatus;
    assigneeId: string | null;
    version: number;
  };
  stage: {
    id: string;
    name: string;
    isFinal: boolean;
    requiresApproval: boolean;
  };
  requester: ActorSummary;
  approver: ActorSummary | null;
}

export interface IssueItem {
  id: string;
  organizationId: string;
  taskId: string;
  reporterId: string;
  resolverId: string | null;
  title: string;
  description: string;
  priority: IssuePriority;
  status: IssueStatus;
  resolutionDetails: string | null;
  reportedAt: string;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
  task: {
    id: string;
    title: string;
    status: TaskStatus;
    assigneeId: string | null;
    creatorId: string;
  };
  reporter: ActorSummary;
  resolver: ActorSummary | null;
}

export interface AttendanceSessionItem {
  id: string;
  organizationId: string;
  userId: string;
  checkInAt: string;
  checkOutAt: string | null;
  durationMinutes: number | null;
  timezone: string;
  notes: string | null;
}

export interface AttendanceHistoryItem extends AttendanceSessionItem {
  user?: ActorSummary;
}

export interface AttendanceTodayResponse {
  localDate: string;
  timezone: string;
  isCheckedIn: boolean;
  activeSession: AttendanceSessionItem | null;
  sessions: AttendanceSessionItem[];
  totalMinutesToday: number;
}

export type NotificationPushStatus = 'PENDING' | 'SENT' | 'FAILED' | 'SKIPPED';

export interface NotificationItem {
  id: string;
  organizationId: string;
  userId: string;
  type: string;
  title: string;
  message: string;
  entityType: string | null;
  entityId: string | null;
  isRead: boolean;
  readAt: string | null;
  pushStatus?: NotificationPushStatus;
  createdAt: string;
}

export interface NotificationsListResponse extends PaginatedList<NotificationItem> {
  unreadCount: number;
}

export interface AuditActivityItem {
  id: string;
  organizationId: string;
  actorId: string | null;
  actor: ActorSummary | null;
  entityType: string;
  entityId: string;
  task?: { id: string; title: string };
  action: string;
  previousState: unknown;
  newState: unknown;
  remarks?: string | null;
  createdAt: string;
}

export interface CalendarEventItem {
  id: string;
  entityType: 'Task' | 'Project' | 'Approval';
  entityId: string;
  title: string;
  date: string;
  status: string;
  priority?: string;
}

export interface CalendarEventsResponse {
  range: {
    startDate: string;
    endDate: string;
  };
  events: CalendarEventItem[];
}

export interface WorkflowStageItem {
  id: string;
  workflowId: string;
  name: string;
  description: string | null;
  orderIndex: number;
  color: string;
  isInitial: boolean;
  isFinal: boolean;
  requiresApproval: boolean;
  createdAt?: string;
}

export interface WorkflowSummary {
  id: string;
  organizationId: string;
  departmentId: string | null;
  name: string;
  description: string | null;
  isActive: boolean;
  isTemplate: boolean;
  createdAt: string;
  updatedAt: string;
  department: { id: string; name: string; code: string | null } | null;
  stages: WorkflowStageItem[];
  _count: {
    tasks: number;
  };
}

export interface UserInvitationSummary {
  id: string;
  organizationId: string;
  departmentId: string | null;
  email: string;
  role: UserRole;
  expiresAt: string;
  createdAt: string;
}

export interface TaskAttachmentItem {
  id: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedById: string;
  createdAt: string;
}

export interface TaskIssueRecord {
  id: string;
  organizationId: string;
  taskId: string;
  reporterId: string;
  resolverId: string | null;
  title: string;
  description: string;
  priority: IssuePriority;
  status: IssueStatus;
  resolutionDetails: string | null;
  reportedAt: string;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskApprovalRecord {
  id: string;
  organizationId: string;
  taskId: string;
  stageId: string;
  requesterId: string;
  approverId: string | null;
  status: ApprovalStatus;
  comments: string | null;
  requestedAt: string;
  actionedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskActivityLogItem {
  id: string;
  organizationId: string;
  taskId: string;
  actorId: string;
  action: string;
  previousState: string | null;
  newState: string | null;
  remarks: string | null;
  createdAt: string;
}

export interface TaskDetail extends TaskSummary {
  workflow: {
    id: string;
    name: string;
    stages: WorkflowStageItem[];
  };
  attachments: TaskAttachmentItem[];
  issues: TaskIssueRecord[];
  approvals: TaskApprovalRecord[];
  activityLogs: TaskActivityLogItem[];
}

export interface UserPreferenceItem {
  userId: string;
  emailNotifications: boolean;
  pushNotifications: boolean;
  theme: 'system' | 'light' | 'dark';
  updatedAt: string;
}

export interface SettingsProfile {
  id: string;
  organizationId: string;
  departmentId: string | null;
  email: string;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
  role: UserRole;
  timezone: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  preference: UserPreferenceItem | null;
}

export interface OrganizationSettings {
  id: string;
  name: string;
  slug: string;
  timezone: string;
  logoUrl: string | null;
  createdAt: string;
  updatedAt: string;
}
