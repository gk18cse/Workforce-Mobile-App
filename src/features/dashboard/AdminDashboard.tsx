import {
  Activity,
  AlertTriangle,
  Building2,
  CalendarDays,
  CheckCircle2,
  Clock,
  FolderKanban,
  ListTodo,
  RefreshCw,
  ShieldCheck,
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
  formatDateTime,
  formatShortDate,
  getStatusBadgeVariant,
} from './utils/formatters';

export function AdminDashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const {
    analyticsQuery,
    reportsQuery,
    departmentsQuery,
    projectsQuery,
    approvalsQuery,
    issuesQuery,
    auditQuery,
    calendarQuery,
    notificationsQuery,
    refetchAll,
  } = useDashboardData();

  if (analyticsQuery.isLoading) {
    return <LoadingIndicator label="Loading organization command metrics..." />;
  }

  if (analyticsQuery.isError || !analyticsQuery.data) {
    return (
      <PanelErrorState
        message={
          analyticsQuery.error instanceof Error
            ? analyticsQuery.error.message
            : 'Failed to load organization dashboard analytics.'
        }
        onRetry={() => void refetchAll()}
      />
    );
  }

  const metrics = analyticsQuery.data;
  const reports = reportsQuery.data;
  const departments = departmentsQuery.data?.items ?? [];
  const projects = projectsQuery.data?.items ?? [];
  const approvals = approvalsQuery.data?.items ?? [];
  const issues = issuesQuery.data?.items ?? [];
  const auditItems = auditQuery.data?.items ?? [];
  const calendarEvents = calendarQuery.data?.events ?? [];
  const notifications = notificationsQuery.data?.items ?? [];

  const maxDeptMembers = Math.max(1, ...departments.map((d) => d._count.users));

  return (
    <div className="space-y-6 sm:space-y-8 animate-in fade-in duration-200">
      {/* Executive Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-5 sm:p-6 bg-card border border-border/80 rounded-2xl shadow-neu">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-sans font-extrabold text-foreground tracking-tight">
              Organization Overview
            </h1>
            <Badge variant="brand">ADMIN</Badge>
            {user?.organization && (
              <Badge variant="neutral">{user.organization.name}</Badge>
            )}
          </div>
          <p className="text-xs sm:text-sm text-muted-foreground mt-1 font-sans">
            Signed in as{' '}
            <span className="font-semibold text-foreground">
              {user?.firstName} {user?.lastName}
            </span>
            . Live workforce, department, approval, and operational health metrics scoped to your
            organization.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button variant="outline" size="sm" onClick={() => void refetchAll()}>
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Refresh</span>
          </Button>
          <Button variant="primary" size="sm" onClick={() => navigate('/analytics')}>
            <span>Reports & Analytics</span>
          </Button>
        </div>
      </div>

      {/* Primary KPI Grid */}
      <section aria-label="Organization Key Performance Indicators">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
          <KpiMetricCard
            label="Active Workforce"
            value={metrics.activeUsersCount ?? 0}
            subtitle={`Across ${metrics.totalDepartmentsCount ?? 0} departments`}
            icon={Users}
            accent="teal"
          />
          <KpiMetricCard
            label="Active Check-Ins"
            value={metrics.activeCheckInsCount ?? 0}
            subtitle="Open attendance sessions right now"
            icon={UserCheck}
            accent="emerald"
          />
          <KpiMetricCard
            label="Organization Tasks"
            value={metrics.totalTasks}
            subtitle={`${metrics.overdueTasks} overdue across portfolio`}
            icon={ListTodo}
            accent={metrics.overdueTasks > 0 ? 'amber' : 'teal'}
          />
          <KpiMetricCard
            label="Pending Approvals"
            value={metrics.pendingApprovalsCount}
            subtitle="Workflow gates awaiting decision"
            icon={CheckCircle2}
            accent={metrics.pendingApprovalsCount > 0 ? 'amber' : 'emerald'}
          />
          <KpiMetricCard
            label="Open Issues"
            value={metrics.openIssuesCount}
            subtitle="Active OPEN / IN_PROGRESS blockers"
            icon={AlertTriangle}
            accent={metrics.openIssuesCount > 0 ? 'rose' : 'emerald'}
          />
          <KpiMetricCard
            label="Projects"
            value={metrics.totalProjectsCount}
            subtitle="Active organization portfolio"
            icon={FolderKanban}
            accent="teal"
          />
          <KpiMetricCard
            label="Logged Hours (30d)"
            value={reports ? `${reports.attendanceSummary.totalHours}h` : '—'}
            subtitle={
              reports
                ? `${reports.attendanceSummary.completedSessions} completed sessions`
                : 'Loading period summary'
            }
            icon={Clock}
            accent="emerald"
          />
          <KpiMetricCard
            label="Unread Alerts"
            value={metrics.unreadNotifications}
            subtitle="Unread items in your inbox"
            icon={ShieldCheck}
            accent="teal"
          />
        </div>
      </section>

      {/* Task Distribution + Departments Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <StatusDistributionCard
          title="Task Status Distribution"
          description="Real-time status breakdown across all organization tasks"
          totalTasks={metrics.totalTasks}
          tasksByStatus={metrics.tasksByStatus}
        />

        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div className="min-w-0">
              <CardTitle>Departments Overview</CardTitle>
              <CardDescription>Headcount and project allocation per department</CardDescription>
            </div>
            <SectionHeaderAction label="Manage" onClick={() => navigate('/departments')} />
          </CardHeader>
          <CardContent className="space-y-4">
            {departmentsQuery.isLoading ? (
              <LoadingIndicator label="Loading departments..." />
            ) : departmentsQuery.isError ? (
              <PanelErrorState
                message="Unable to load departments."
                onRetry={() => void departmentsQuery.refetch()}
              />
            ) : departments.length === 0 ? (
              <EmptySectionState message="No departments created yet." />
            ) : (
              departments.map((dept) => {
                const ratio = Math.round((dept._count.users / maxDeptMembers) * 100);
                return (
                  <div key={dept.id} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <Building2 className="w-3.5 h-3.5 text-primary shrink-0" />
                        <span className="font-bold text-foreground truncate">{dept.name}</span>
                        {dept.code && <Badge variant="neutral">{dept.code}</Badge>}
                      </div>
                      <div className="flex items-center gap-2 shrink-0 text-[11px] text-muted-foreground">
                        <span>{dept._count.users} users</span>
                        <span>•</span>
                        <span>{dept._count.projects} projects</span>
                      </div>
                    </div>
                    <div className="w-full h-2 bg-background border border-border rounded-full overflow-hidden shadow-neu-inset">
                      <div
                        className="h-full bg-primary rounded-full transition-all duration-300"
                        style={{ width: `${Math.max(8, ratio)}%` }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      </div>

      {/* Pending Approvals + Open Issues */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle>Pending Approvals Queue</CardTitle>
              <CardDescription>Tasks awaiting manager or admin approval</CardDescription>
            </div>
            <SectionHeaderAction label="Queue" onClick={() => navigate('/approvals')} />
          </CardHeader>
          <CardContent className="space-y-3">
            {approvalsQuery.isLoading ? (
              <LoadingIndicator label="Loading approvals..." />
            ) : approvalsQuery.isError ? (
              <PanelErrorState
                message="Unable to load pending approvals."
                onRetry={() => void approvalsQuery.refetch()}
              />
            ) : approvals.length === 0 ? (
              <EmptySectionState message="No pending approvals in queue." />
            ) : (
              approvals.map((appr) => (
                <div
                  key={appr.id}
                  className="p-3 bg-background border border-border/70 rounded-xl shadow-neu-sm flex items-start justify-between gap-3"
                >
                  <div className="min-w-0">
                    <h4 className="font-bold text-xs text-foreground truncate">
                      {appr.task.title}
                    </h4>
                    <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
                      Stage: {appr.stage.name} • Requested by {appr.requester.firstName}{' '}
                      {appr.requester.lastName}
                    </p>
                  </div>
                  <Badge variant={getStatusBadgeVariant(appr.status)}>{appr.status}</Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle>Issue & Blocker Summary</CardTitle>
              <CardDescription>Latest organization issues flagged against tasks</CardDescription>
            </div>
            <SectionHeaderAction label="All Issues" onClick={() => navigate('/issues')} />
          </CardHeader>
          <CardContent className="space-y-3">
            {issuesQuery.isLoading ? (
              <LoadingIndicator label="Loading issues..." />
            ) : issuesQuery.isError ? (
              <PanelErrorState
                message="Unable to load issues."
                onRetry={() => void issuesQuery.refetch()}
              />
            ) : issues.length === 0 ? (
              <EmptySectionState message="No issues reported across tasks." />
            ) : (
              issues.map((issue) => (
                <div
                  key={issue.id}
                  className="p-3 bg-background border border-border/70 rounded-xl shadow-neu-sm flex items-start justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge variant={getStatusBadgeVariant(issue.priority)}>{issue.priority}</Badge>
                      <Badge variant={getStatusBadgeVariant(issue.status)}>{issue.status}</Badge>
                    </div>
                    <h4 className="font-bold text-xs text-foreground mt-1.5 truncate">
                      {issue.title}
                    </h4>
                    <p className="text-[11px] text-muted-foreground truncate">
                      Task: {issue.task.title}
                    </p>
                  </div>
                  <span className="text-[10px] text-muted-foreground shrink-0">
                    {formatShortDate(issue.reportedAt)}
                  </span>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Projects Portfolio + Notifications / Audit / Calendar */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle>Projects Overview</CardTitle>
              <CardDescription>Active portfolio status</CardDescription>
            </div>
            <SectionHeaderAction label="View All" onClick={() => navigate('/projects')} />
          </CardHeader>
          <CardContent className="space-y-3">
            {projectsQuery.isLoading ? (
              <LoadingIndicator label="Loading projects..." />
            ) : projectsQuery.isError ? (
              <PanelErrorState
                message="Unable to load projects."
                onRetry={() => void projectsQuery.refetch()}
              />
            ) : projects.length === 0 ? (
              <EmptySectionState message="No projects created yet." />
            ) : (
              projects.map((proj) => (
                <div
                  key={proj.id}
                  className="p-3 bg-background border border-border/70 rounded-xl shadow-neu-sm space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <h4 className="font-bold text-xs text-foreground truncate">{proj.name}</h4>
                    <Badge variant={getStatusBadgeVariant(proj.status)}>{proj.status}</Badge>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                    <span>{proj.department?.name ?? 'Unassigned Dept'}</span>
                    <span>{proj._count.tasks} tasks</span>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle>Recent Audit Activity</CardTitle>
              <CardDescription>Latest organization audit entries</CardDescription>
            </div>
            <SectionHeaderAction label="Audit Log" onClick={() => navigate('/audit-log')} />
          </CardHeader>
          <CardContent className="space-y-3">
            {auditQuery.isLoading ? (
              <LoadingIndicator label="Loading audit log..." />
            ) : auditQuery.isError ? (
              <PanelErrorState
                message="Unable to load audit entries."
                onRetry={() => void auditQuery.refetch()}
              />
            ) : auditItems.length === 0 ? (
              <EmptySectionState message="No audit entries recorded yet." />
            ) : (
              auditItems.map((entry) => (
                <div key={entry.id} className="flex items-start gap-2.5 text-xs">
                  <div className="w-7 h-7 rounded-lg bg-secondary border border-border flex items-center justify-center shrink-0">
                    <Activity className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-foreground truncate">{entry.action}</p>
                    <p className="text-[11px] text-muted-foreground truncate">
                      {entry.actor
                        ? `${entry.actor.firstName} ${entry.actor.lastName}`
                        : 'System'}{' '}
                      • {entry.entityType}
                    </p>
                    <span className="text-[10px] text-muted-foreground">
                      {formatDateTime(entry.createdAt)}
                    </span>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle>Deadlines & Inbox</CardTitle>
              <CardDescription>Upcoming calendar milestones & alerts</CardDescription>
            </div>
            <SectionHeaderAction label="Calendar" onClick={() => navigate('/calendar')} />
          </CardHeader>
          <CardContent className="space-y-3">
            {calendarQuery.isLoading ? (
              <LoadingIndicator label="Loading milestones..." />
            ) : calendarQuery.isError ? (
              <PanelErrorState
                message="Unable to load upcoming calendar events."
                onRetry={() => void calendarQuery.refetch()}
              />
            ) : calendarEvents.length === 0 && notifications.length === 0 ? (
              <EmptySectionState message="No upcoming milestones or recent alerts." />
            ) : (
              <>
                {calendarEvents.slice(0, 3).map((evt) => (
                  <div
                    key={evt.id}
                    className="p-2.5 bg-background border border-border/70 rounded-xl shadow-neu-sm flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <CalendarDays className="w-3.5 h-3.5 text-primary shrink-0" />
                      <span className="text-xs font-semibold text-foreground truncate">
                        {evt.title}
                      </span>
                    </div>
                    <span className="text-[10px] font-bold text-primary shrink-0">
                      {formatShortDate(evt.date)}
                    </span>
                  </div>
                ))}
                {notifications.slice(0, 2).map((notif) => (
                  <div
                    key={notif.id}
                    className="p-2.5 bg-primary/5 border border-primary/15 rounded-xl text-xs"
                  >
                    <p className="font-bold text-foreground truncate">{notif.title}</p>
                    <p className="text-[11px] text-muted-foreground truncate">{notif.message}</p>
                  </div>
                ))}
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
