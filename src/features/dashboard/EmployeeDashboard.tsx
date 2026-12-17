import {
  Activity,
  AlertTriangle,
  Bell,
  CheckCircle2,
  CheckSquare,
  Clock,
  FolderKanban,
  RefreshCw,
  UserCheck,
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
  formatDurationMinutes,
  formatShortDate,
  getStatusBadgeVariant,
} from './utils/formatters';

export function EmployeeDashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const {
    analyticsQuery,
    tasksQuery,
    reviewTasksQuery,
    projectsQuery,
    issuesQuery,
    attendanceQuery,
    auditQuery,
    notificationsQuery,
    refetchAll,
  } = useDashboardData();

  if (analyticsQuery.isLoading) {
    return <LoadingIndicator label="Loading your workspace..." />;
  }

  if (analyticsQuery.isError || !analyticsQuery.data) {
    return (
      <PanelErrorState
        message={
          analyticsQuery.error instanceof Error
            ? analyticsQuery.error.message
            : 'Failed to load your dashboard summary.'
        }
        onRetry={() => void refetchAll()}
      />
    );
  }

  const metrics = analyticsQuery.data;
  const tasks = tasksQuery.data?.items ?? [];
  const reviewTasks = reviewTasksQuery.data?.items ?? [];
  const projects = projectsQuery.data?.items ?? [];
  const issues = issuesQuery.data?.items ?? [];
  const attendanceToday = attendanceQuery.data;
  const auditItems = auditQuery.data?.items ?? [];
  const notifications = notificationsQuery.data?.items ?? [];

  const completedCount = metrics.tasksByStatus.COMPLETED ?? 0;

  return (
    <div className="space-y-6 sm:space-y-8 animate-in fade-in duration-200">
      {/* Executive Welcome Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-5 sm:p-6 bg-card border border-border/80 rounded-2xl shadow-neu">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-sans font-extrabold text-foreground tracking-tight">
              My Workspace
            </h1>
            <Badge variant="emerald">EMPLOYEE</Badge>
            {user?.department && <Badge variant="neutral">{user.department.name}</Badge>}
          </div>
          <p className="text-xs sm:text-sm text-muted-foreground mt-1 font-sans">
            Welcome back,{' '}
            <span className="font-semibold text-foreground">
              {user?.firstName} {user?.lastName}
            </span>
            . Track your assigned tasks, daily attendance, pending reviews, and notifications.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button variant="outline" size="sm" onClick={() => void refetchAll()}>
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Refresh</span>
          </Button>
          <Button variant="primary" size="sm" onClick={() => navigate('/attendance')}>
            <span>Attendance View</span>
          </Button>
        </div>
      </div>

      {/* Employee KPIs */}
      <section aria-label="Employee Key Performance Indicators">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
          <KpiMetricCard
            label="My Tasks"
            value={metrics.totalTasks}
            subtitle={`${metrics.overdueTasks} overdue tasks`}
            icon={CheckSquare}
            accent={metrics.overdueTasks > 0 ? 'amber' : 'teal'}
          />
          <KpiMetricCard
            label="Completed Tasks"
            value={completedCount}
            subtitle="Completed tasks assigned to or created by you"
            icon={CheckCircle2}
            accent="emerald"
          />
          <KpiMetricCard
            label="My Attendance Today"
            value={
              attendanceToday
                ? formatDurationMinutes(attendanceToday.totalMinutesToday)
                : formatDurationMinutes(metrics.myAttendanceToday.minutesLogged)
            }
            subtitle={
              (attendanceToday?.isCheckedIn ?? metrics.myAttendanceToday.isCheckedIn)
                ? 'Active check-in session running'
                : 'Not checked in right now'
            }
            icon={
              (attendanceToday?.isCheckedIn ?? metrics.myAttendanceToday.isCheckedIn)
                ? UserCheck
                : Clock
            }
            accent={
              (attendanceToday?.isCheckedIn ?? metrics.myAttendanceToday.isCheckedIn)
                ? 'emerald'
                : 'teal'
            }
          />
          <KpiMetricCard
            label="Pending Actions"
            value={metrics.pendingApprovalsCount + metrics.openIssuesCount}
            subtitle={`${metrics.pendingApprovalsCount} pending approvals • ${metrics.openIssuesCount} open issues`}
            icon={AlertTriangle}
            accent={metrics.openIssuesCount > 0 ? 'rose' : 'amber'}
          />
          <KpiMetricCard
            label="Projects"
            value={metrics.totalProjectsCount}
            subtitle="Active organization projects"
            icon={FolderKanban}
            accent="teal"
          />
          <KpiMetricCard
            label="Unread Notifications"
            value={metrics.unreadNotifications}
            subtitle="Alerts requiring attention"
            icon={Bell}
            accent="teal"
          />
        </div>
      </section>

      {/* My Task Status Breakdown + My Tasks */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <StatusDistributionCard
          title="My Task Progress"
          description="Tasks assigned to or created by you"
          totalTasks={metrics.totalTasks}
          tasksByStatus={metrics.tasksByStatus}
        />

        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle>My Assigned & Created Tasks</CardTitle>
              <CardDescription>Only tasks belonging to your account</CardDescription>
            </div>
            <SectionHeaderAction label="View All" onClick={() => navigate('/tasks')} />
          </CardHeader>
          <CardContent className="space-y-3">
            {tasksQuery.isLoading ? (
              <LoadingIndicator label="Loading your tasks..." />
            ) : tasksQuery.isError ? (
              <PanelErrorState
                message="Unable to load your tasks."
                onRetry={() => void tasksQuery.refetch()}
              />
            ) : tasks.length === 0 ? (
              <EmptySectionState message="You have no assigned or created tasks yet." />
            ) : (
              tasks.map((task) => (
                <div
                  key={task.id}
                  className="p-3 bg-background border border-border/70 rounded-xl shadow-neu-sm flex items-start justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge variant={getStatusBadgeVariant(task.priority)}>{task.priority}</Badge>
                      {task.project && (
                        <span className="text-[11px] text-muted-foreground truncate">
                          {task.project.name}
                        </span>
                      )}
                    </div>
                    <h4 className="font-bold text-xs text-foreground mt-1 truncate">{task.title}</h4>
                    <p className="text-[11px] text-muted-foreground">
                      Stage: {task.currentStage?.name ?? 'Default'} • Due{' '}
                      {formatShortDate(task.dueDate)}
                    </p>
                  </div>
                  <Badge variant={getStatusBadgeVariant(task.status)}>{task.status}</Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Attendance Today + Pending Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle>Attendance Today</CardTitle>
              <CardDescription>
                {attendanceToday
                  ? `${attendanceToday.localDate} (${attendanceToday.timezone})`
                  : 'Local day attendance summary'}
              </CardDescription>
            </div>
            <SectionHeaderAction label="Sessions" onClick={() => navigate('/attendance')} />
          </CardHeader>
          <CardContent className="space-y-3">
            {attendanceQuery.isLoading ? (
              <LoadingIndicator label="Loading attendance status..." />
            ) : attendanceQuery.isError ? (
              <PanelErrorState
                message="Unable to load attendance summary."
                onRetry={() => void attendanceQuery.refetch()}
              />
            ) : !attendanceToday ? (
              <EmptySectionState message="Attendance data unavailable." />
            ) : (
              <>
                <div className="p-3.5 bg-background border border-border/70 rounded-xl shadow-neu-sm flex items-center justify-between gap-3">
                  <div>
                    <span className="text-[11px] font-semibold text-muted-foreground block">
                      Current Status
                    </span>
                    <span className="text-sm font-bold text-foreground">
                      {attendanceToday.isCheckedIn ? 'Checked In' : 'Checked Out'}
                    </span>
                  </div>
                  <Badge variant={attendanceToday.isCheckedIn ? 'success' : 'neutral'}>
                    {formatDurationMinutes(attendanceToday.totalMinutesToday)} logged
                  </Badge>
                </div>
                {attendanceToday.sessions.length === 0 ? (
                  <EmptySectionState message="No attendance sessions logged today." />
                ) : (
                  <div className="space-y-2">
                    {attendanceToday.sessions.slice(0, 3).map((sess) => (
                      <div
                        key={sess.id}
                        className="p-2.5 bg-background border border-border/60 rounded-xl flex items-center justify-between text-xs gap-2"
                      >
                        <span className="text-foreground font-medium">
                          In: {formatDateTime(sess.checkInAt)}
                        </span>
                        <span className="text-muted-foreground">
                          {sess.checkOutAt
                            ? `Out: ${formatDateTime(sess.checkOutAt)}`
                            : 'Open Session'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle>Pending Actions & Blockers</CardTitle>
              <CardDescription>
                Your tasks awaiting review and active blockers
              </CardDescription>
            </div>
            <SectionHeaderAction label="Issues" onClick={() => navigate('/issues')} />
          </CardHeader>
          <CardContent className="space-y-3">
            {reviewTasksQuery.isLoading || issuesQuery.isLoading ? (
              <LoadingIndicator label="Loading pending items..." />
            ) : reviewTasksQuery.isError || issuesQuery.isError ? (
              <PanelErrorState
                message="Unable to load pending review tasks or issues."
                onRetry={() => {
                  void reviewTasksQuery.refetch();
                  void issuesQuery.refetch();
                }}
              />
            ) : reviewTasks.length === 0 && issues.length === 0 ? (
              <EmptySectionState message="No pending review actions or open blockers." />
            ) : (
              <>
                {reviewTasks.map((rt) => (
                  <div
                    key={rt.id}
                    className="p-2.5 bg-background border border-border/70 rounded-xl flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-foreground truncate">{rt.title}</p>
                      <p className="text-[11px] text-muted-foreground truncate">
                        Awaiting approval in {rt.currentStage?.name ?? 'Review'}
                      </p>
                    </div>
                    <Badge variant="warning">IN_REVIEW</Badge>
                  </div>
                ))}
                {issues.slice(0, 3).map((issue) => (
                  <div
                    key={issue.id}
                    className="p-2.5 bg-background border border-border/70 rounded-xl flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-foreground truncate">{issue.title}</p>
                      <p className="text-[11px] text-muted-foreground truncate">
                        Task: {issue.task.title}
                      </p>
                    </div>
                    <Badge variant={getStatusBadgeVariant(issue.status)}>{issue.status}</Badge>
                  </div>
                ))}
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Projects + My Activity + Notifications */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle>Projects</CardTitle>
              <CardDescription>Organization projects</CardDescription>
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
              <EmptySectionState message="No active projects." />
            ) : (
              projects.slice(0, 4).map((proj) => (
                <div
                  key={proj.id}
                  className="p-2.5 bg-background border border-border/70 rounded-xl flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-foreground truncate">{proj.name}</p>
                    <p className="text-[10px] text-muted-foreground">
                      Due {formatShortDate(proj.deadline)}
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
              <CardTitle>My Activity</CardTitle>
              <CardDescription>Recent task transitions</CardDescription>
            </div>
            <SectionHeaderAction label="Timeline" onClick={() => navigate('/audit-log')} />
          </CardHeader>
          <CardContent className="space-y-3">
            {auditQuery.isLoading ? (
              <LoadingIndicator label="Loading activity..." />
            ) : auditQuery.isError ? (
              <PanelErrorState
                message="Unable to load your activity timeline."
                onRetry={() => void auditQuery.refetch()}
              />
            ) : auditItems.length === 0 ? (
              <EmptySectionState message="No recent task activity." />
            ) : (
              auditItems.slice(0, 4).map((item) => (
                <div key={item.id} className="flex items-start gap-2.5 text-xs">
                  <div className="w-7 h-7 rounded-lg bg-secondary border border-border flex items-center justify-center shrink-0">
                    <Activity className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-foreground truncate">
                      {item.task?.title ?? item.action}
                    </p>
                    <p className="text-[11px] text-muted-foreground truncate">
                      {item.action} • {formatDateTime(item.createdAt)}
                    </p>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle>My Notifications</CardTitle>
              <CardDescription>{metrics.unreadNotifications} unread alerts</CardDescription>
            </div>
            <SectionHeaderAction label="Inbox" onClick={() => navigate('/notifications')} />
          </CardHeader>
          <CardContent className="space-y-2.5">
            {notificationsQuery.isLoading ? (
              <LoadingIndicator label="Loading notifications..." />
            ) : notificationsQuery.isError ? (
              <PanelErrorState
                message="Unable to load notifications."
                onRetry={() => void notificationsQuery.refetch()}
              />
            ) : notifications.length === 0 ? (
              <EmptySectionState message="Your notification inbox is empty." />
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
