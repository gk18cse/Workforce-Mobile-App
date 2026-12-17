import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  Building2,
  CalendarDays,
  CheckCircle2,
  CheckSquare,
  ClipboardList,
  Clock,
  FolderKanban,
  LayoutDashboard,
  Settings,
  UserCog,
  Workflow,
  type LucideIcon,
} from 'lucide-react';
import type { UserRole } from '../../types/auth';

export interface NavItemConfig {
  id: string;
  label: string;
  path: string;
  icon: LucideIcon;
  roles: UserRole[];
  badgeKey?: 'notifications' | 'approvals' | 'tasks';
}

export interface NavSectionConfig {
  title?: string;
  items: NavItemConfig[];
}

export const NAV_SECTIONS: NavSectionConfig[] = [
  {
    items: [
      {
        id: 'dashboard',
        label: 'Dashboard',
        path: '/dashboard',
        icon: LayoutDashboard,
        roles: ['ADMIN', 'MANAGER', 'EMPLOYEE'],
      },
    ],
  },
  {
    title: 'Administration',
    items: [
      {
        id: 'users',
        label: 'Users & Invites',
        path: '/users',
        icon: UserCog,
        roles: ['ADMIN', 'MANAGER'],
      },
      {
        id: 'departments',
        label: 'Departments',
        path: '/departments',
        icon: Building2,
        roles: ['ADMIN'],
      },
      {
        id: 'analytics',
        label: 'Analytics & Reports',
        path: '/analytics',
        icon: BarChart3,
        roles: ['ADMIN', 'MANAGER'],
      },
    ],
  },
  {
    title: 'Team & Operations',
    items: [
      {
        id: 'projects',
        label: 'Projects',
        path: '/projects',
        icon: FolderKanban,
        roles: ['ADMIN', 'MANAGER', 'EMPLOYEE'],
      },
      {
        id: 'workflows',
        label: 'Workflows',
        path: '/workflows',
        icon: Workflow,
        roles: ['ADMIN', 'MANAGER', 'EMPLOYEE'],
      },
      {
        id: 'tasks-mgmt',
        label: 'Assign & Track Tasks',
        path: '/tasks',
        icon: ClipboardList,
        roles: ['ADMIN', 'MANAGER'],
        badgeKey: 'tasks',
      },
      {
        id: 'approvals',
        label: 'Approvals',
        path: '/approvals',
        icon: CheckCircle2,
        roles: ['ADMIN', 'MANAGER'],
        badgeKey: 'approvals',
      },
      {
        id: 'issues',
        label: 'Issues & Blockers',
        path: '/issues',
        icon: AlertTriangle,
        roles: ['ADMIN', 'MANAGER', 'EMPLOYEE'],
      },
      {
        id: 'calendar',
        label: 'Calendar',
        path: '/calendar',
        icon: CalendarDays,
        roles: ['ADMIN', 'MANAGER', 'EMPLOYEE'],
      },
    ],
  },
  {
    title: 'My Workspace',
    items: [
      {
        id: 'my-tasks',
        label: 'My Tasks',
        path: '/tasks',
        icon: CheckSquare,
        roles: ['EMPLOYEE'],
        badgeKey: 'tasks',
      },
      {
        id: 'attendance',
        label: 'Attendance',
        path: '/attendance',
        icon: Clock,
        roles: ['ADMIN', 'MANAGER', 'EMPLOYEE'],
      },
      {
        id: 'audit-log',
        label: 'Activity & Audit Log',
        path: '/audit-log',
        icon: Activity,
        roles: ['ADMIN', 'MANAGER', 'EMPLOYEE'],
      },
    ],
  },
  {
    title: 'System',
    items: [
      {
        id: 'notifications',
        label: 'Notifications',
        path: '/notifications',
        icon: Bell,
        roles: ['ADMIN', 'MANAGER', 'EMPLOYEE'],
        badgeKey: 'notifications',
      },
      {
        id: 'settings',
        label: 'Settings',
        path: '/settings',
        icon: Settings,
        roles: ['ADMIN', 'MANAGER', 'EMPLOYEE'],
      },
    ],
  },
];

export function getVisibleNavSections(role: UserRole): NavSectionConfig[] {
  return NAV_SECTIONS.map((section) => ({
    ...section,
    items: section.items.filter((item) => item.roles.includes(role)),
  })).filter((section) => section.items.length > 0);
}

export function getPageMeta(pathname: string, role?: UserRole): { title: string; section: string } {
  if (pathname.startsWith('/dashboard')) {
    const title =
      role === 'ADMIN'
        ? 'Organization Command Dashboard'
        : role === 'MANAGER'
          ? 'Team Operations Dashboard'
          : 'My Workspace Dashboard';
    return { title, section: 'Overview' };
  }
  if (pathname.startsWith('/users')) return { title: 'Users & Invitations', section: 'Administration' };
  if (pathname.startsWith('/departments')) return { title: 'Departments', section: 'Administration' };
  if (pathname.startsWith('/analytics')) return { title: 'Analytics & Reports', section: 'Administration' };
  if (pathname.startsWith('/projects')) return { title: 'Enterprise Projects', section: 'Operations' };
  if (pathname.startsWith('/workflows')) return { title: 'Workflow Stage Boards', section: 'Operations' };
  if (pathname.startsWith('/tasks')) return { title: 'Tasks & Execution', section: 'Operations' };
  if (pathname.startsWith('/approvals')) return { title: 'Approval Queue', section: 'Operations' };
  if (pathname.startsWith('/issues')) return { title: 'Issues & Blockers', section: 'Operations' };
  if (pathname.startsWith('/calendar')) return { title: 'Milestones & Calendar', section: 'Scheduling' };
  if (pathname.startsWith('/attendance')) return { title: 'Attendance & Time Tracking', section: 'My Workspace' };
  if (pathname.startsWith('/audit-log')) return { title: 'Activity Traceability', section: 'Compliance' };
  if (pathname.startsWith('/notifications')) return { title: 'Notifications Center', section: 'System' };
  if (pathname.startsWith('/settings')) return { title: 'Account & Organization Settings', section: 'System' };
  return { title: 'WorkFlow Pro', section: 'Portal' };
}
