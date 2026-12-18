import {
  BarChart3,
  CheckCircle2,
  ClipboardList,
  Clock,
  Download,
  FolderKanban,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../components/ui/Card';
import { AlertBanner, FormError } from '../../components/ui/FormError';
import { LoadingIndicator } from '../../components/ui/LoadingIndicator';
import { ApiError } from '../../lib/apiClient';
import type { AnalyticsReportsData } from '../../types/workforce';
import { useAuth } from '../auth/useAuth';
import {
  EmptySectionState,
  KpiMetricCard,
  PanelErrorState,
  StatusDistributionCard,
} from '../dashboard/components/DashboardWidgets';
import {
  formatDurationMinutes,
  formatProjectStatusLabel,
  getStatusBadgeVariant,
} from '../dashboard/utils/formatters';
import { useDepartmentsList } from '../departments/useDepartments';
import { analyticsDateRangeSchema, toAnalyticsUtcRange } from './analyticsSchemas';
import { useAnalyticsDashboard, useAnalyticsReports } from './useAnalytics';

function formatYmdUtcDaysAgo(daysAgo: number): string {
  const now = new Date();
  const target = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - daysAgo)
  );
  return target.toISOString().slice(0, 10);
}

function escapeCsvCell(value: string | number): string {
  const raw = String(value);
  // Neutralize formula injection characters before CSV quoting
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

function buildReportsCsv(data: AnalyticsReportsData, departmentName: string): string {
  const lines: string[] = [
    [
      escapeCsvCell('Category'),
      escapeCsvCell('Metric / Status'),
      escapeCsvCell('Count / Value'),
      escapeCsvCell('Range Start'),
      escapeCsvCell('Range End'),
      escapeCsvCell('Department Filter'),
    ].join(','),
  ];

  const appendRows = (
    category: string,
    rows: Array<{ label: string; value: string | number }>
  ) => {
    for (const row of rows) {
      lines.push(
        [
          escapeCsvCell(category),
          escapeCsvCell(row.label),
          escapeCsvCell(row.value),
          escapeCsvCell(data.range.startDate),
          escapeCsvCell(data.range.endDate),
          escapeCsvCell(departmentName),
        ].join(',')
      );
    }
  };

  appendRows(
    'Tasks by Status',
    data.tasksByStatus.map((r) => ({ label: r.status, value: r.count }))
  );
  appendRows(
    'Tasks by Priority',
    data.tasksByPriority.map((r) => ({ label: r.priority, value: r.count }))
  );
  appendRows(
    'Projects by Status',
    data.projectsByStatus.map((r) => ({ label: r.status, value: r.count }))
  );
  appendRows(
    'Approvals by Status',
    data.approvalsByStatus.map((r) => ({ label: r.status, value: r.count }))
  );
  appendRows(
    'Issues by Status',
    data.issuesByStatus.map((r) => ({ label: r.status, value: r.count }))
  );
  appendRows('Attendance Summary', [
    { label: 'Completed Sessions', value: data.attendanceSummary.completedSessions },
    { label: 'Total Minutes', value: data.attendanceSummary.totalMinutes },
    { label: 'Total Hours', value: data.attendanceSummary.totalHours },
  ]);

  return lines.join('\r\n');
}

function BarBreakdownCard({
  title,
  description,
  emptyMessage,
  rows,
  formatLabel,
}: {
  title: string;
  description: string;
  emptyMessage: string;
  rows: Array<{ key: string; count: number }>;
  formatLabel?: (key: string) => string;
}) {
  const total = rows.reduce((sum, item) => sum + item.count, 0);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        {rows.length === 0 || total === 0 ? (
          <EmptySectionState message={emptyMessage} />
        ) : (
          <div className="space-y-3">
            {rows.map((item) => {
              const pct = total > 0 ? Math.round((item.count / total) * 100) : 0;
              return (
                <div key={item.key} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <Badge variant={getStatusBadgeVariant(item.key)}>
                      {formatLabel ? formatLabel(item.key) : item.key.replace(/_/g, ' ')}
                    </Badge>
                    <span className="font-bold text-foreground">
                      {item.count} ({pct}%)
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-secondary overflow-hidden">
                    <div
                      className="h-full rounded-full bg-primary transition-all duration-300"
                      style={{ width: `${Math.max(4, pct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function AnalyticsPage() {
  const { user } = useAuth();
  const isManagerOrAdmin = user?.role === 'ADMIN' || user?.role === 'MANAGER';

  const [startDateInput, setStartDateInput] = useState(() => formatYmdUtcDaysAgo(30));
  const [endDateInput, setEndDateInput] = useState(() => formatYmdUtcDaysAgo(0));
  const [departmentId, setDepartmentId] = useState('');

  const rangeValidation = useMemo(
    () =>
      analyticsDateRangeSchema.safeParse({
        startDate: startDateInput,
        endDate: endDateInput,
      }),
    [startDateInput, endDateInput]
  );

  const rangeError = rangeValidation.success
    ? null
    : rangeValidation.error.issues[0]?.message ?? 'Invalid date range';

  const utcRange = useMemo(() => {
    if (!rangeValidation.success) return null;
    return toAnalyticsUtcRange(startDateInput, endDateInput);
  }, [rangeValidation.success, startDateInput, endDateInput]);

  const dashboardQuery = useAnalyticsDashboard();
  const departmentsQuery = useDepartmentsList({ page: 1, limit: 100 });
  const reportsQuery = useAnalyticsReports(
    {
      startDate: utcRange?.startDate,
      endDate: utcRange?.endDate,
      departmentId: departmentId || undefined,
    },
    { enabled: isManagerOrAdmin && rangeValidation.success && Boolean(utcRange) }
  );

  const departments = useMemo(
    () => departmentsQuery.data?.items ?? [],
    [departmentsQuery.data?.items]
  );

  const selectedDepartmentName = useMemo(() => {
    if (!departmentId) return 'All Departments';
    return departments.find((d) => d.id === departmentId)?.name ?? departmentId;
  }, [departmentId, departments]);

  const reportData = reportsQuery.data;

  const taskStatusMap = useMemo(() => {
    const map: Record<string, number> = {};
    for (const row of reportData?.tasksByStatus ?? []) {
      map[row.status] = row.count;
    }
    return map;
  }, [reportData?.tasksByStatus]);

  const periodTotalTasks = useMemo(
    () => (reportData?.tasksByStatus ?? []).reduce((sum, item) => sum + item.count, 0),
    [reportData?.tasksByStatus]
  );

  const completedTasksCount = taskStatusMap.COMPLETED ?? 0;
  const completionRateLabel =
    periodTotalTasks > 0
      ? `${Math.round((completedTasksCount / periodTotalTasks) * 100)}%`
      : '—';

  const totalApprovalsCount = useMemo(
    () => (reportData?.approvalsByStatus ?? []).reduce((sum, item) => sum + item.count, 0),
    [reportData?.approvalsByStatus]
  );

  const totalIssuesCount = useMemo(
    () => (reportData?.issuesByStatus ?? []).reduce((sum, item) => sum + item.count, 0),
    [reportData?.issuesByStatus]
  );

  const totalProjectsInReport = useMemo(
    () => (reportData?.projectsByStatus ?? []).reduce((sum, item) => sum + item.count, 0),
    [reportData?.projectsByStatus]
  );

  const hasAnyReportData =
    periodTotalTasks > 0 ||
    totalApprovalsCount > 0 ||
    totalIssuesCount > 0 ||
    totalProjectsInReport > 0 ||
    (reportData?.attendanceSummary.completedSessions ?? 0) > 0;

  const handleApplyPreset = (days: number) => {
    setStartDateInput(formatYmdUtcDaysAgo(days));
    setEndDateInput(formatYmdUtcDaysAgo(0));
  };

  const handleReset = () => {
    setStartDateInput(formatYmdUtcDaysAgo(30));
    setEndDateInput(formatYmdUtcDaysAgo(0));
    setDepartmentId('');
  };

  const handleExportCsv = () => {
    if (!reportData) return;
    const csv = buildReportsCsv(reportData, selectedDepartmentName);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = `workforce-analytics-${startDateInput}-to-${endDateInput}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(objectUrl);
  };

  if (!isManagerOrAdmin) {
    return (
      <Card className="space-y-3">
        <AlertBanner
          variant="error"
          message="Organization analytics and historical reports are restricted to Admin and Manager accounts."
        />
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Safe CSV Export */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl font-bold text-foreground">
            Analytics &amp; Reports
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Live workforce performance, project progress, approvals, and attendance summaries for{' '}
            <span className="font-semibold text-foreground">
              {user?.organization?.name ?? 'your organization'}
            </span>
            .
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          disabled={!reportData || reportsQuery.isLoading}
          onClick={handleExportCsv}
        >
          <Download className="w-4 h-4 mr-1.5" aria-hidden="true" />
          Export CSV Report
        </Button>
      </div>

      {/* Filters Card */}
      <Card className="space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1">
            <div>
              <label
                htmlFor="analytics-start-date"
                className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1"
              >
                Start Date
              </label>
              <input
                id="analytics-start-date"
                type="date"
                value={startDateInput}
                onChange={(e) => setStartDateInput(e.target.value)}
                className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </div>

            <div>
              <label
                htmlFor="analytics-end-date"
                className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1"
              >
                End Date
              </label>
              <input
                id="analytics-end-date"
                type="date"
                value={endDateInput}
                onChange={(e) => setEndDateInput(e.target.value)}
                className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </div>

            <div>
              <label
                htmlFor="analytics-department-filter"
                className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1"
              >
                Department (Tasks &amp; Projects)
              </label>
              <select
                id="analytics-department-filter"
                value={departmentId}
                onChange={(e) => setDepartmentId(e.target.value)}
                className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
              >
                <option value="">All Departments</option>
                {departments.map((dept) => (
                  <option key={dept.id} value={dept.id}>
                    {dept.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => handleApplyPreset(7)}>
              Last 7d
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => handleApplyPreset(30)}>
              Last 30d
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => handleApplyPreset(90)}>
              Last 90d
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={handleReset}>
              Reset
            </Button>
          </div>
        </div>

        <FormError message={rangeError ?? undefined} />

        {departmentId && (
          <p className="text-[11px] text-muted-foreground">
            Department filter applies to Task and Project metrics. Issues, Approvals, and Attendance
            totals reflect organization-wide activity in the selected date window.
          </p>
        )}
      </Card>

      {/* Organization Live KPIs */}
      {dashboardQuery.data && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <KpiMetricCard
            label="Active Workforce"
            value={dashboardQuery.data.activeUsersCount ?? 0}
            subtitle={`${dashboardQuery.data.totalDepartmentsCount ?? 0} departments • ${dashboardQuery.data.activeCheckInsCount ?? 0} checked in now`}
            icon={Users}
            accent="teal"
          />
          <KpiMetricCard
            label="Period Tasks"
            value={periodTotalTasks}
            subtitle={`Completion rate: ${completionRateLabel} (${completedTasksCount} done)`}
            icon={ClipboardList}
            accent="emerald"
          />
          <KpiMetricCard
            label="Period Approvals"
            value={totalApprovalsCount}
            subtitle={`${dashboardQuery.data.pendingApprovalsCount} pending overall • ${totalIssuesCount} issues in range`}
            icon={CheckCircle2}
            accent="amber"
          />
          <KpiMetricCard
            label="Completed Attendance"
            value={`${reportData?.attendanceSummary.totalHours ?? 0}h`}
            subtitle={
              reportData
                ? `${reportData.attendanceSummary.completedSessions} sessions (${formatDurationMinutes(reportData.attendanceSummary.totalMinutes)})`
                : 'Select a valid range'
            }
            icon={Clock}
            accent="rose"
          />
        </div>
      )}

      {/* Historical Report Charts & Breakdowns */}
      {!rangeValidation.success ? (
        <Card className="py-10 text-center">
          <p className="text-sm font-semibold text-foreground">Invalid report date window</p>
          <p className="text-xs text-muted-foreground mt-1">
            Adjust Start Date and End Date so End Date is on or after Start Date.
          </p>
        </Card>
      ) : reportsQuery.isLoading ? (
        <Card>
          <LoadingIndicator label="Loading analytics report..." />
        </Card>
      ) : reportsQuery.isError ? (
        <PanelErrorState
          message={
            reportsQuery.error instanceof ApiError
              ? reportsQuery.error.message
              : 'Unable to load organization analytics report.'
          }
          onRetry={() => void reportsQuery.refetch()}
        />
      ) : !reportData || !hasAnyReportData ? (
        <Card className="py-12 text-center space-y-2">
          <div className="w-12 h-12 rounded-2xl bg-secondary/70 text-primary mx-auto flex items-center justify-center">
            <BarChart3 className="w-6 h-6" aria-hidden="true" />
          </div>
          <h2 className="text-base font-bold text-foreground">No analytics activity in range</h2>
          <p className="text-sm text-muted-foreground max-w-md mx-auto">
            No tasks, projects, approvals, issues, or completed attendance sessions matched the
            selected filters.
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <StatusDistributionCard
            title="Task Completion & Status"
            description="Distribution of tasks created within the selected period"
            totalTasks={periodTotalTasks}
            tasksByStatus={taskStatusMap}
          />

          <BarBreakdownCard
            title="Task Priority Breakdown"
            description="Workload distribution across priority levels"
            emptyMessage="No task priority records found in this window."
            rows={reportData.tasksByPriority.map((r) => ({ key: r.priority, count: r.count }))}
          />

          <BarBreakdownCard
            title="Project Progress Overview"
            description="Projects grouped by current backend lifecycle status"
            emptyMessage="No projects matched the selected department filter."
            rows={reportData.projectsByStatus.map((r) => ({ key: r.status, count: r.count }))}
            formatLabel={formatProjectStatusLabel}
          />

          <BarBreakdownCard
            title="Approval Statistics"
            description="Approval requests created within the selected date window"
            emptyMessage="No approval requests recorded in this window."
            rows={reportData.approvalsByStatus.map((r) => ({ key: r.status, count: r.count }))}
          />

          <BarBreakdownCard
            title="Issues & Blockers Summary"
            description="Operational blockers reported during the period"
            emptyMessage="No issues reported in this date window."
            rows={reportData.issuesByStatus.map((r) => ({ key: r.status, count: r.count }))}
          />

          <Card>
            <CardHeader>
              <CardTitle>Attendance &amp; Operational Summary</CardTitle>
              <CardDescription>
                Completed shifts logged between {startDateInput} and {endDateInput}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-3 rounded-xl bg-secondary/40 border border-border/60">
                  <p className="text-muted-foreground font-semibold">Completed Shifts</p>
                  <p className="text-lg font-extrabold text-foreground mt-1">
                    {reportData.attendanceSummary.completedSessions}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-secondary/40 border border-border/60">
                  <p className="text-muted-foreground font-semibold">Total Hours</p>
                  <p className="text-lg font-extrabold text-foreground mt-1">
                    {reportData.attendanceSummary.totalHours}h
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-secondary/40 border border-border/60">
                  <p className="text-muted-foreground font-semibold">Total Minutes</p>
                  <p className="text-lg font-extrabold text-foreground mt-1">
                    {reportData.attendanceSummary.totalMinutes}m
                  </p>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-background/70 border border-border/60 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-muted-foreground font-medium">
                  <FolderKanban className="w-4 h-4 text-primary" aria-hidden="true" />
                  Tracked Projects in Scope
                </span>
                <span className="font-bold text-foreground">{totalProjectsInReport}</span>
              </div>

              <div className="p-3 rounded-xl bg-background/70 border border-border/60 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-muted-foreground font-medium">
                  <ShieldAlert className="w-4 h-4 text-primary" aria-hidden="true" />
                  Open Organization Issues (Current)
                </span>
                <span className="font-bold text-foreground">
                  {dashboardQuery.data?.openIssuesCount ?? 0}
                </span>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
