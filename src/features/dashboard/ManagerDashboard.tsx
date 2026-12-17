import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Clock,
  FolderKanban,
  RefreshCw,
  UserCheck,
  Users,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/Card';
import { LoadingIndicator } from '../../components/ui/LoadingIndicator';
import { useAuth } from '../auth/useAuth';
import { useDashboardData } from './useDashboardData';
import {
  EmptySectionState,
  KpiMetricCard,
  PanelErrorState,
  SectionHeaderAction,
  StatusDistributionCard,
} from './components/DashboardWidgets';
import {
  formatDurationMinutes,
  formatShortDate,
  getStatusBadgeVariant,
} from './utils/formatters';

export function ManagerDashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const {
    analyticsQuery,
    usersQuery,
    projectsQuery,
    tasksQuery,
    approvalsQuery,
    issuesQuery,
    notificationsQuery,
    refetchAll,
  } = useDashboardData();

  if (analyticsQuery.isLoading) {
    return <LoadingIndicator label="Loading team operations dashboard..." />;
  }

  if (analyticsQuery.isError || !analyticsQuery.data) {
    return (
      <PanelErrorState
        message={
          analyticsQuery.error instanceof Error
            ? analyticsQuery.error.message
            : 'Failed to load manager dashboard metrics.'
        }
        onRetry={() => void refetchAll()}
      />
    );
  }

  const metrics = analyticsQuery.data;
  const usersList = usersQuery.data?.items ?? [];
  const projects = projectsQuery.data?.items ?? [];
  const tasks = tasksQuery.data?.items ?? [];
  const approvals = approvalsQuery.data?.items ?? [];
  const issues = issuesQuery.data?.items ?? [];
  const notifications = notificationsQuery.data?.items ?? [];

  return (
    <div className="space-y-6 sm:space-y-8 animate-in fade-in duration-200">
      {/* Executive Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-5 sm:p-6 bg-card border border-border/80 rounded-2xl shadow-neu">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-sans font-extrabold text-foreground tracking-tight">
              Team Operations Overview
            </h1>
            <Badge variant="amber">MANAGER</Badge>
            {user?.organization && (
              <Badge variant="neutral">{user.organization.name}</Badge>
            )}
          </div>
          <p className="text-xs sm:text-sm text-muted-foreground mt-1 font-sans">
            Welcome back,{' '}
            <span className="font-semibold text-foreground">
              {user?.firstName} {user?.lastName}
            </span>
            . Monitor team execution, workflow approvals, blockers, and project milestones.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button variant="outline" size="sm" onClick={() => void refetchAll()}>
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Refresh</span>
          </Button>
          <Button variant="primary" size="sm" onClick={() => navigate('/approvals')}>
            <span>Review Approvals</span>
          </Button>
        </div>
      </div>

      {/* KPI Grid */}
      <section aria-label="Manager Key Performance Indicators">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
          <KpiMetricCard
            label="Team Members"
            value={metrics.activeUsersCount ?? 0}
            subtitle={`${metrics.activeCheckInsCount ?? 0} active check-ins right now`}
            icon={Users}
            accent="teal"
          />
          <KpiMetricCard
            label="Tasks in Scope"
            value={metrics.totalTasks}
            subtitle={`${metrics.overdueTasks} overdue tasks`}
            icon={ClipboardList}
            accent={metrics.overdueTasks > 0 ? 'amber' : 'teal'}
          />
          <KpiMetricCard
            label="Pending Approvals"
            value={metrics.pendingApprovalsCount}
            subtitle="Stage gates awaiting decision"
            icon={CheckCircle2}
            accent={metrics.pendingApprovalsCount > 0 ? 'amber' : 'emerald'}
          />
          <KpiMetricCard
            label="Team Issues"
            value={metrics.openIssuesCount}
            subtitle="Open blockers needing resolution"
            icon={AlertTriangle}
            accent={metrics.openIssuesCount > 0 ? 'rose' : 'emerald'}
          />
          <KpiMetricCard
            label="Active Projects"
            value={metrics.totalProjectsCount}
            subtitle="Organization projects tracked"
            icon={FolderKanban}
            accent="teal"
          />
          <KpiMetricCard
            label="My Attendance Today"
            value={formatDurationMinutes(metrics.myAttendanceToday.minutesLogged)}
            subtitle={
              metrics.myAttendanceToday.isCheckedIn
                ? 'Currently checked in'
                : 'Currently checked out'
            }
            icon={metrics.myAttendanceToday.isCheckedIn ? UserCheck : Clock}
            accent={metrics.myAttendanceToday.isCheckedIn ? 'emerald' : 'teal'}
          />
        </div>
      </section>

      {/* Task Distribution + Team Task Progress */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <StatusDistributionCard
          title="Team Task Progress"
          description="Live workflow distribution across organization tasks"
          totalTasks={metrics.totalTasks}
          tasksByStatus={metrics.tasksByStatus}
        />

        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle>Recent Team Tasks</CardTitle>
              <CardDescription>Latest tracked tasks and workflow stages</CardDescription>
            </div>
            <SectionHeaderAction label="All Tasks" onClick={() => navigate('/tasks')} />
          </CardHeader>
          <CardContent className="space-y-3">
            {tasksQuery.isLoading ? (
              <LoadingIndicator label="Loading tasks..." />
            ) : tasksQuery.isError ? (
              <PanelErrorState
                message="Unable to load team tasks."
                onRetry={() => void tasksQuery.refetch()}
              />
            ) : tasks.length === 0 ? (
              <EmptySectionState message="No tasks found in organization." />
            ) : (
              tasks.map((task) => (
                <div
                  key={task.id}
                  className="p-3 bg-background border border-border/70 rounded-xl shadow-neu-sm flex items-start justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge variant={getStatusBadgeVariant(task.priority)}>{task.priority}</Badge>
                      {task.currentStage && (
                        <span className="text-[11px] font-medium text-muted-foreground">
                          {task.currentStage.name}
                        </span>
                      )}
                    </div>
                    <h4 className="font-bold text-xs text-foreground mt-1 truncate">{task.title}</h4>
                    <p className="text-[11px] text-muted-foreground truncate">
                      {task.assignee
                        ? `${task.assignee.firstName} ${task.assignee.lastName}`
                        : 'Unassigned'}{' '}
                      • Due {formatShortDate(task.dueDate)}
                    </p>
                  </div>
                  <Badge variant={getStatusBadgeVariant(task.status)}>{task.status}</Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Approvals Queue + Team Issues */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle>Pending Approvals</CardTitle>
              <CardDescription>Requests requiring manager sign-off</CardDescription>
            </div>
            <SectionHeaderAction label="Open Queue" onClick={() => navigate('/approvals')} />
          </CardHeader>
          <CardContent className="space-y-3">
            {approvalsQuery.isLoading ? (
              <LoadingIndicator label="Loading approvals..." />
            ) : approvalsQuery.isError ? (
              <PanelErrorState
                message="Unable to load approvals queue."
                onRetry={() => void approvalsQuery.refetch()}
              />
            ) : approvals.length === 0 ? (
              <EmptySectionState message="No pending approvals." />
            ) : (
              approvals.map((appr) => (
                <div
                  key={appr.id}
                  className="p-3 bg-background border border-border/70 rounded-xl shadow-neu-sm flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <h4 className="font-bold text-xs text-foreground truncate">
                      {appr.task.title}
                    </h4>
                    <p className="text-[11px] text-muted-foreground truncate">
                      {appr.stage.name} • {appr.requester.firstName} {appr.requester.lastName}
                    </p>
                  </div>
                  <Badge variant="warning">PENDING</Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle>Team Issues & Blockers</CardTitle>
              <CardDescription>Open escalations blocking task progression</CardDescription>
            </div>
            <SectionHeaderAction label="Manage" onClick={() => navigate('/issues')} />
          </CardHeader>
          <CardContent className="space-y-3">
            {issuesQuery.isLoading ? (
              <LoadingIndicator label="Loading issues..." />
            ) : issuesQuery.isError ? (
              <PanelErrorState
                message="Unable to load team issues."
                onRetry={() => void issuesQuery.refetch()}
              />
            ) : issues.length === 0 ? (
              <EmptySectionState message="No active team issues." />
            ) : (
              issues.map((issue) => (
                <div
                  key={issue.id}
                  className="p-3 bg-background border border-border/70 rounded-xl shadow-neu-sm flex items-start justify-between gap-3"
                >
                  <div className="min-w-0">
                    <h4 className="font-bold text-xs text-foreground truncate">{issue.title}</h4>
                    <p className="text-[11px] text-muted-foreground truncate">
                      Task: {issue.task.title} • {issue.reporter.firstName} {issue.reporter.lastName}
                    </p>
                  </div>
                  <Badge variant={getStatusBadgeVariant(issue.status)}>{issue.status}</Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Team Directory + Projects + Notifications */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle>Team Roster</CardTitle>
              <CardDescription>Active organization members</CardDescription>
            </div>
            <SectionHeaderAction label="Directory" onClick={() => navigate('/users')} />
          </CardHeader>
          <CardContent className="space-y-2.5">
            {usersQuery.isLoading ? (
              <LoadingIndicator label="Loading team..." />
            ) : usersQuery.isError ? (
              <PanelErrorState
                message="Unable to load team directory."
                onRetry={() => void usersQuery.refetch()}
              />
            ) : usersList.length === 0 ? (
              <EmptySectionState message="No team members available." />
            ) : (
              usersList.map((member) => (
                <div
                  key={member.id}
                  className="p-2.5 bg-background border border-border/70 rounded-xl flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-foreground truncate">
                      {member.firstName} {member.lastName}
                    </p>
                    <p className="text-[10px] text-muted-foreground truncate">
                      {member.department?.name ?? 'No department'}
                    </p>
                  </div>
                  <Badge variant={member.role === 'ADMIN' ? 'brand' : member.role === 'MANAGER' ? 'amber' : 'emerald'}>
                    {member.role}
                  </Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle>Assigned Projects</CardTitle>
              <CardDescription>Portfolio overview</CardDescription>
            </div>
            <SectionHeaderAction label="Projects" onClick={() => navigate('/projects')} />
          </CardHeader>
          <CardContent className="space-y-2.5">
            {projectsQuery.isLoading ? (
              <LoadingIndicator label="Loading projects..." />
            ) : projectsQuery.isError ? (
              <PanelErrorState
                message="Unable to load projects."
                onRetry={() => void projectsQuery.refetch()}
              />
            ) : projects.length === 0 ? (
              <EmptySectionState message="No projects found." />
            ) : (
              projects.map((proj) => (
                <div
                  key={proj.id}
                  className="p-2.5 bg-background border border-border/70 rounded-xl flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-foreground truncate">{proj.name}</p>
                    <p className="text-[10px] text-muted-foreground">
                      Due {formatShortDate(proj.deadline)} • {proj._count.tasks} tasks
                    </p>
                  </div>
                  <Badge variant={getStatusBadgeVariant(proj.status)}>{proj.status}</Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle>Recent Notifications</CardTitle>
              <CardDescription>{metrics.unreadNotifications} unread alerts</CardDescription>
            </div>
            <SectionHeaderAction label="Inbox" onClick={() => navigate('/notifications')} />
          </CardHeader>
          <CardContent className="space-y-2.5">
            {notificationsQuery.isLoading ? (
              <LoadingIndicator label="Loading alerts..." />
            ) : notificationsQuery.isError ? (
              <PanelErrorState
                message="Unable to load notifications."
                onRetry={() => void notificationsQuery.refetch()}
              />
            ) : notifications.length === 0 ? (
              <EmptySectionState message="No recent notifications." />
            ) : (
              notifications.slice(0, 4).map((notif) => (
                <div
                  key={notif.id}
                  className={`p-2.5 rounded-xl border text-xs ${
                    notif.isRead
                      ? 'bg-background border-border/70'
                      : 'bg-primary/5 border-primary/20'
                  }`}
                >
                  <p className="font-bold text-foreground truncate">{notif.title}</p>
                  <p className="text-[11px] text-muted-foreground truncate">{notif.message}</p>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
