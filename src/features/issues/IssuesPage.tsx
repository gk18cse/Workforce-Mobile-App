import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  Plus,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { AlertBanner, FormError } from '../../components/ui/FormError';
import { Input } from '../../components/ui/Input';
import { LoadingIndicator } from '../../components/ui/LoadingIndicator';
import { Modal } from '../../components/ui/Modal';
import { useToast } from '../../components/ui/useToast';
import { ApiError } from '../../lib/apiClient';
import type { IssueItem, IssuePriority, IssueStatus } from '../../types/workforce';
import { useAuth } from '../auth/useAuth';
import { formatDateTime, getStatusBadgeVariant } from '../dashboard/utils/formatters';
import { useTasksList } from '../tasks/useTasks';
import {
  createIssueSchema,
  ISSUE_PRIORITY_VALUES,
  ISSUE_STATUS_VALUES,
  resolveIssueSchema,
} from './issuesSchemas';
import { useIssueMutations, useIssuesList } from './useIssues';

export function IssuesPage() {
  const { user } = useAuth();
  const { showSuccess, showError } = useToast();
  const canResolveIssues = user?.role === 'ADMIN' || user?.role === 'MANAGER';

  const [statusFilter, setStatusFilter] = useState<'ALL' | IssueStatus>('ALL');
  const [priorityFilter, setPriorityFilter] = useState<'ALL' | IssuePriority>('ALL');
  const [localFilterText, setLocalFilterText] = useState('');
  const [page, setPage] = useState(1);

  const issuesQuery = useIssuesList({
    page,
    limit: 20,
    status: statusFilter === 'ALL' ? undefined : statusFilter,
    priority: priorityFilter === 'ALL' ? undefined : priorityFilter,
  });

  // Load accessible tasks so any user can report an issue against a task they have access to.
  const tasksQuery = useTasksList({ page: 1, limit: 100 });
  const { createMutation, resolveMutation } = useIssueMutations();

  // Create issue modal
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [taskId, setTaskId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<IssuePriority>('HIGH');
  const [createErrors, setCreateErrors] = useState<Record<string, string>>({});
  const [createApiError, setCreateApiError] = useState<string | null>(null);

  // Detail modal
  const [viewingIssue, setViewingIssue] = useState<IssueItem | null>(null);

  // Resolve modal
  const [resolvingIssue, setResolvingIssue] = useState<IssueItem | null>(null);
  const [resolutionDetails, setResolutionDetails] = useState('');
  const [resolveStatus, setResolveStatus] = useState<'RESOLVED' | 'CLOSED'>('RESOLVED');
  const [resolveErrors, setResolveErrors] = useState<Record<string, string>>({});
  const [resolveApiError, setResolveApiError] = useState<string | null>(null);

  const issues = useMemo(() => issuesQuery.data?.items ?? [], [issuesQuery.data?.items]);
  const pagination = issuesQuery.data?.pagination;
  const tasks = tasksQuery.data?.items ?? [];

  const visibleIssues = useMemo(() => {
    const q = localFilterText.trim().toLowerCase();
    if (!q) return issues;
    return issues.filter(
      (issue) =>
        issue.title.toLowerCase().includes(q) ||
        issue.description.toLowerCase().includes(q) ||
        issue.task.title.toLowerCase().includes(q)
    );
  }, [issues, localFilterText]);

  const openCreateModal = () => {
    setTaskId(tasks[0]?.id ?? '');
    setTitle('');
    setDescription('');
    setPriority('HIGH');
    setCreateErrors({});
    setCreateApiError(null);
    setIsCreateOpen(true);
  };

  const openResolveModal = (issue: IssueItem) => {
    setResolvingIssue(issue);
    setResolutionDetails('');
    setResolveStatus('RESOLVED');
    setResolveErrors({});
    setResolveApiError(null);
  };

  const handleCreateSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setCreateErrors({});
    setCreateApiError(null);

    const parsed = createIssueSchema.safeParse({
      taskId,
      title,
      description,
      priority,
    });

    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!nextErrors[key]) nextErrors[key] = issue.message;
      }
      setCreateErrors(nextErrors);
      return;
    }

    try {
      const created = await createMutation.mutateAsync({
        taskId: parsed.data.taskId,
        payload: {
          title: parsed.data.title,
          description: parsed.data.description,
          priority: parsed.data.priority,
        },
      });
      setIsCreateOpen(false);
      showSuccess(
        'Issue Reported',
        `"${created.issue.title}" logged and task status updated to BLOCKED.`
      );
    } catch (error) {
      setCreateApiError(error instanceof ApiError ? error.message : 'Unable to report issue.');
    }
  };

  const handleResolveSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!resolvingIssue) return;
    setResolveErrors({});
    setResolveApiError(null);

    const parsed = resolveIssueSchema.safeParse({
      resolutionDetails,
      status: resolveStatus,
    });

    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!nextErrors[key]) nextErrors[key] = issue.message;
      }
      setResolveErrors(nextErrors);
      return;
    }

    try {
      const resolved = await resolveMutation.mutateAsync({
        issueId: resolvingIssue.id,
        payload: parsed.data,
      });
      if (viewingIssue?.id === resolved.issue.id) {
        setViewingIssue(resolved.issue);
      }
      setResolvingIssue(null);
      showSuccess(
        'Blocker Resolved',
        `Issue marked ${resolved.issue.status} and linked task unblocked if no open blockers remain.`
      );
    } catch (error) {
      const msg = error instanceof ApiError ? error.message : 'Unable to resolve issue.';
      setResolveApiError(msg);
      showError('Resolution Failed', msg);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 sm:p-6 bg-card border border-border/80 rounded-2xl shadow-neu">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-sans font-extrabold text-foreground tracking-tight">
              Issues & Task Blockers
            </h1>
            <Badge variant="danger">
              <AlertTriangle className="w-3.5 h-3.5 mr-1" aria-hidden="true" />
              {pagination?.total ?? issues.length} Issues
            </Badge>
          </div>
          <p className="text-xs sm:text-sm text-muted-foreground mt-1">
            Report execution blockers against accessible tasks and track manager resolution.
          </p>
        </div>

        <Button variant="primary" onClick={openCreateModal} className="shrink-0">
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>Report Issue</span>
        </Button>
      </div>

      {!canResolveIssues && (
        <AlertBanner
          variant="info"
          title="Employee Scope"
          message="You can view issues on your tasks and report new blockers. Only Managers and Administrators can resolve or close blockers."
        />
      )}

      {/* Filters */}
      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-center">
          <div className="relative lg:col-span-2">
            <Search
              className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="text"
              aria-label="Filter loaded issues"
              value={localFilterText}
              onChange={(event) => setLocalFilterText(event.target.value)}
              placeholder="Filter loaded issues by title or task..."
              className="w-full bg-background border border-border rounded-xl pl-9 pr-4 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary shadow-neu-inset"
            />
          </div>

          <select
            aria-label="Filter issues by status"
            value={statusFilter}
            onChange={(event) => {
              setStatusFilter(event.target.value as 'ALL' | IssueStatus);
              setPage(1);
            }}
            className="w-full bg-background border border-border rounded-xl px-3 py-2 text-xs text-foreground focus:outline-none focus:border-primary"
          >
            <option value="ALL">All Statuses</option>
            {ISSUE_STATUS_VALUES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter issues by priority"
            value={priorityFilter}
            onChange={(event) => {
              setPriorityFilter(event.target.value as 'ALL' | IssuePriority);
              setPage(1);
            }}
            className="w-full bg-background border border-border rounded-xl px-3 py-2 text-xs text-foreground focus:outline-none focus:border-primary"
          >
            <option value="ALL">All Priorities</option>
            {ISSUE_PRIORITY_VALUES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </div>
      </Card>

      {/* List */}
      {issuesQuery.isLoading ? (
        <LoadingIndicator label="Loading reported issues..." />
      ) : issuesQuery.isError ? (
        <AlertBanner
          variant="error"
          title="Unable to load issues"
          message={
            issuesQuery.error instanceof Error
              ? issuesQuery.error.message
              : 'Failed to retrieve issues.'
          }
        >
          <Button variant="outline" size="sm" onClick={() => void issuesQuery.refetch()}>
            Retry
          </Button>
        </AlertBanner>
      ) : visibleIssues.length === 0 ? (
        <Card className="p-8 text-center">
          <CheckCircle2 className="w-10 h-10 text-[#2E7D5E] mx-auto mb-2" aria-hidden="true" />
          <p className="text-sm font-semibold text-foreground">No matching issues found</p>
          <p className="text-xs text-muted-foreground mt-1">
            No blockers match the selected filters in your organization scope.
          </p>
        </Card>
      ) : (
        <>
          <div className="space-y-4">
            {visibleIssues.map((issue) => {
              const isOpen = issue.status === 'OPEN' || issue.status === 'IN_PROGRESS';
              return (
                <Card key={issue.id} className="space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={getStatusBadgeVariant(issue.priority)}>
                          {issue.priority}
                        </Badge>
                        <Badge variant={getStatusBadgeVariant(issue.status)}>{issue.status}</Badge>
                        <span className="text-[11px] text-muted-foreground">
                          Reported {formatDateTime(issue.reportedAt)}
                        </span>
                      </div>
                      <h3 className="font-bold text-sm text-foreground">{issue.title}</h3>
                      <p className="text-xs text-muted-foreground line-clamp-2">
                        {issue.description}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setViewingIssue(issue)}
                        aria-label={`Inspect issue ${issue.title}`}
                      >
                        <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                        Details
                      </Button>

                      {canResolveIssues && isOpen && (
                        <Button
                          variant="success"
                          size="sm"
                          onClick={() => openResolveModal(issue)}
                          aria-label={`Resolve ${issue.title}`}
                        >
                          <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                          Resolve
                        </Button>
                      )}
                    </div>
                  </div>

                  <div className="pt-3 border-t border-border/60 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                    <span>
                      Task: <strong className="text-foreground">{issue.task.title}</strong> (
                      {issue.task.status})
                    </span>
                    <span>
                      Reporter: {issue.reporter.firstName} {issue.reporter.lastName}
                      {issue.resolver &&
                        ` • Resolved by ${issue.resolver.firstName} ${issue.resolver.lastName}`}
                    </span>
                  </div>
                </Card>
              );
            })}
          </div>

          {pagination && pagination.totalPages > 1 && (
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>
                Page {pagination.page} of {pagination.totalPages} ({pagination.total} total)
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={pagination.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </>
      )}

      {/* Report Issue Modal */}
      <Modal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        title="Report Task Blocker / Issue"
        subtitle="Reporting an issue atomically marks the target task BLOCKED on the backend."
        icon={<AlertTriangle className="w-4 h-4" aria-hidden="true" />}
      >
        <form noValidate onSubmit={(e) => void handleCreateSubmit(e)} className="space-y-4">
          {createApiError && <AlertBanner variant="error" message={createApiError} />}

          <div className="space-y-1.5">
            <label
              htmlFor="issue-task"
              className="block font-sratome font-bold uppercase tracking-wider text-muted-foreground text-[11px]"
            >
              Affected Task <span className="text-rose-500">*</span>
            </label>
            <select
              id="issue-task"
              value={taskId}
              onChange={(e) => setTaskId(e.target.value)}
              className="w-full bg-background border border-border rounded-xl px-3 py-2.5 text-xs text-foreground focus:outline-none focus:border-primary"
            >
              <option value="">Select an accessible task...</option>
              {tasks.map((task) => (
                <option key={task.id} value={task.id}>
                  {task.title} ({task.status})
                </option>
              ))}
            </select>
            <FormError message={createErrors.taskId} />
          </div>

          <Input
            id="issue-title"
            label="Issue Title"
            required
            placeholder="e.g. Lockout Key Missing at Bay 4"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            error={createErrors.title}
          />

          <div className="space-y-1.5">
            <label
              htmlFor="issue-description"
              className="block font-sratome font-bold uppercase tracking-wider text-muted-foreground text-[11px]"
            >
              Description <span className="text-rose-500">*</span>
            </label>
            <textarea
              id="issue-description"
              rows={3}
              placeholder="Explain what is blocking execution and required support..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full bg-background border border-border rounded-xl px-3.5 py-2.5 text-xs text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:border-primary"
            />
            <FormError message={createErrors.description} />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="issue-priority"
              className="block font-sratome font-bold uppercase tracking-wider text-muted-foreground text-[11px]"
            >
              Issue Priority
            </label>
            <select
              id="issue-priority"
              value={priority}
              onChange={(e) => setPriority(e.target.value as IssuePriority)}
              className="w-full bg-background border border-border rounded-xl px-3 py-2.5 text-xs text-foreground focus:outline-none focus:border-primary"
            >
              {ISSUE_PRIORITY_VALUES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setIsCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={createMutation.isPending}>
              Submit Blocker
            </Button>
          </div>
        </form>
      </Modal>

      {/* Issue Detail Modal */}
      <Modal
        isOpen={Boolean(viewingIssue)}
        onClose={() => setViewingIssue(null)}
        title={viewingIssue?.title ?? 'Issue Details'}
        subtitle={
          viewingIssue ? `Task: ${viewingIssue.task.title} (${viewingIssue.status})` : undefined
        }
        icon={<AlertTriangle className="w-4 h-4" aria-hidden="true" />}
      >
        {viewingIssue && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap gap-2">
              <Badge variant={getStatusBadgeVariant(viewingIssue.priority)}>
                {viewingIssue.priority}
              </Badge>
              <Badge variant={getStatusBadgeVariant(viewingIssue.status)}>
                {viewingIssue.status}
              </Badge>
            </div>
            <p className="text-foreground leading-relaxed whitespace-pre-wrap">
              {viewingIssue.description}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 bg-background border border-border/60 rounded-2xl">
              <div>
                <span className="text-muted-foreground block">Reporter</span>
                <span className="font-semibold text-foreground">
                  {viewingIssue.reporter.firstName} {viewingIssue.reporter.lastName}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block">Reported At</span>
                <span className="font-semibold text-foreground">
                  {formatDateTime(viewingIssue.reportedAt)}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block">Task Status</span>
                <span className="font-semibold text-foreground">{viewingIssue.task.status}</span>
              </div>
              <div>
                <span className="text-muted-foreground block">Resolved By</span>
                <span className="font-semibold text-foreground">
                  {viewingIssue.resolver
                    ? `${viewingIssue.resolver.firstName} ${viewingIssue.resolver.lastName}`
                    : 'Pending'}
                </span>
              </div>
            </div>
            {viewingIssue.resolutionDetails && (
              <div className="p-3 bg-[#2E7D5E]/10 border border-[#2E7D5E]/25 rounded-xl space-y-1">
                <span className="font-bold text-[#2E7D5E] dark:text-[#3EB386] block">
                  Resolution Details ({formatDateTime(viewingIssue.resolvedAt)})
                </span>
                <p className="text-foreground whitespace-pre-wrap">
                  {viewingIssue.resolutionDetails}
                </p>
              </div>
            )}
            <div className="flex justify-end gap-2">
              {canResolveIssues &&
                (viewingIssue.status === 'OPEN' || viewingIssue.status === 'IN_PROGRESS') && (
                  <Button
                    variant="success"
                    onClick={() => openResolveModal(viewingIssue)}
                  >
                    Resolve Issue
                  </Button>
                )}
              <Button variant="primary" onClick={() => setViewingIssue(null)}>
                Close
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Resolve Issue Modal (ADMIN & MANAGER only) */}
      <Modal
        isOpen={Boolean(resolvingIssue)}
        onClose={() => setResolvingIssue(null)}
        title="Resolve Task Issue"
        subtitle={resolvingIssue?.title}
        icon={<ShieldCheck className="w-4 h-4" aria-hidden="true" />}
      >
        <form noValidate onSubmit={(e) => void handleResolveSubmit(e)} className="space-y-4">
          {resolveApiError && <AlertBanner variant="error" message={resolveApiError} />}

          <div className="space-y-1.5">
            <label
              htmlFor="resolve-status"
              className="block font-sratome font-bold uppercase tracking-wider text-muted-foreground text-[11px]"
            >
              Final Issue State
            </label>
            <select
              id="resolve-status"
              value={resolveStatus}
              onChange={(e) => setResolveStatus(e.target.value as 'RESOLVED' | 'CLOSED')}
              className="w-full bg-background border border-border rounded-xl px-3 py-2.5 text-xs text-foreground focus:outline-none focus:border-primary"
            >
              <option value="RESOLVED">RESOLVED</option>
              <option value="CLOSED">CLOSED</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="resolve-details"
              className="block font-sratome font-bold uppercase tracking-wider text-muted-foreground text-[11px]"
            >
              Resolution Details <span className="text-rose-500">*</span>
            </label>
            <textarea
              id="resolve-details"
              rows={3}
              placeholder="Document the fix or clearance applied..."
              value={resolutionDetails}
              onChange={(e) => setResolutionDetails(e.target.value)}
              className="w-full bg-background border border-border rounded-xl px-3.5 py-2.5 text-xs text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:border-primary"
            />
            <FormError message={resolveErrors.resolutionDetails} />
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setResolvingIssue(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="success" isLoading={resolveMutation.isPending}>
              Confirm Resolution
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export default IssuesPage;
