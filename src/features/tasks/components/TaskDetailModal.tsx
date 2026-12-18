import { Activity, AlertTriangle, CheckCircle2, Clock, Edit3, GitBranch, RefreshCw } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { AlertBanner, FormError } from '../../../components/ui/FormError';
import { Input } from '../../../components/ui/Input';
import { LoadingIndicator } from '../../../components/ui/LoadingIndicator';
import { Modal } from '../../../components/ui/Modal';
import { useToast } from '../../../components/ui/useToast';
import { ApiError } from '../../../lib/apiClient';
import type { IssuePriority, TaskDetail } from '../../../types/workforce';
import { formatDateTime, formatShortDate, getStatusBadgeVariant } from '../../dashboard/utils/formatters';
import { createIssueSchema, ISSUE_PRIORITY_VALUES } from '../../issues/issuesSchemas';
import { useIssueMutations } from '../../issues/useIssues';
import { useTaskDetail } from '../useTasks';
import { TaskAttachmentsPanel } from './TaskAttachmentsPanel';

interface TaskDetailModalProps {
  taskId: string | null;
  onClose: () => void;
  onEditTask: (task: TaskDetail) => void;
}

export function TaskDetailModal({ taskId, onClose, onEditTask }: TaskDetailModalProps) {
  const { showSuccess } = useToast();
  const detailQuery = useTaskDetail(taskId);
  const { createMutation } = useIssueMutations();

  const [showReportBlocker, setShowReportBlocker] = useState(false);
  const [blockerTitle, setBlockerTitle] = useState('');
  const [blockerDesc, setBlockerDesc] = useState('');
  const [blockerPriority, setBlockerPriority] = useState<IssuePriority>('HIGH');
  const [blockerErrors, setBlockerErrors] = useState<Record<string, string>>({});
  const [blockerApiError, setBlockerApiError] = useState<string | null>(null);

  const task = detailQuery.data?.task;
  const sortedStages = task
    ? [...task.workflow.stages].sort((a, b) => a.orderIndex - b.orderIndex)
    : [];

  const handleReportBlocker = async (event: FormEvent) => {
    event.preventDefault();
    if (!task) return;
    setBlockerErrors({});
    setBlockerApiError(null);

    const parsed = createIssueSchema.safeParse({
      taskId: task.id,
      title: blockerTitle,
      description: blockerDesc,
      priority: blockerPriority,
    });

    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!nextErrors[key]) nextErrors[key] = issue.message;
      }
      setBlockerErrors(nextErrors);
      return;
    }

    try {
      await createMutation.mutateAsync({
        taskId: task.id,
        payload: {
          title: parsed.data.title,
          description: parsed.data.description,
          priority: parsed.data.priority,
        },
      });
      setBlockerTitle('');
      setBlockerDesc('');
      setShowReportBlocker(false);
      await detailQuery.refetch();
      showSuccess('Blocker Reported', 'Issue created and task status updated to BLOCKED.');
    } catch (error) {
      setBlockerApiError(error instanceof ApiError ? error.message : 'Unable to report issue.');
    }
  };

  return (
    <Modal
      isOpen={Boolean(taskId)}
      onClose={onClose}
      title={task?.title ?? 'Task Details'}
      subtitle={
        task
          ? `Workflow: ${task.workflow.name} • Version v${task.version}`
          : 'Loading task details...'
      }
      icon={<GitBranch className="w-4 h-4" aria-hidden="true" />}
      maxWidthClassName="max-w-3xl"
    >
      <div className="max-h-[76vh] overflow-y-auto pr-1 space-y-5 text-xs">
        {detailQuery.isLoading ? (
          <LoadingIndicator label="Loading task details, attachments, and activity..." />
        ) : detailQuery.isError || !task ? (
          <AlertBanner
            variant="error"
            title="Unable to load task details"
            message={
              detailQuery.error instanceof Error
                ? detailQuery.error.message
                : 'Failed to retrieve task record.'
            }
          >
            <Button variant="outline" size="sm" onClick={() => void detailQuery.refetch()}>
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              Retry
            </Button>
          </AlertBanner>
        ) : (
          <>
            {/* Status & Quick Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={getStatusBadgeVariant(task.status)}>{task.status}</Badge>
                <Badge variant={getStatusBadgeVariant(task.priority)}>{task.priority}</Badge>
                {task.currentStage && (
                  <Badge variant="brand">Stage: {task.currentStage.name}</Badge>
                )}
                <Badge variant="neutral">v{task.version}</Badge>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setShowReportBlocker((prev) => !prev)}
                >
                  <AlertTriangle className="w-3.5 h-3.5 text-[#C25B4E]" aria-hidden="true" />
                  {showReportBlocker ? 'Hide Blocker Form' : 'Report Blocker'}
                </Button>
                <Button type="button" variant="primary" size="sm" onClick={() => onEditTask(task)}>
                  <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                  Edit Task
                </Button>
              </div>
            </div>

            {task.description && (
              <p className="text-foreground leading-relaxed whitespace-pre-wrap bg-background p-3 rounded-xl border border-border/70">
                {task.description}
              </p>
            )}

            {/* Metadata Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-background p-3.5 rounded-2xl border border-border/60">
              <div>
                <span className="text-muted-foreground block">Project</span>
                <span className="font-semibold text-foreground">
                  {task.project?.name ?? 'Unassigned'}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block">Assignee</span>
                <span className="font-semibold text-foreground">
                  {task.assignee
                    ? `${task.assignee.firstName} ${task.assignee.lastName}`
                    : 'Unassigned'}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block">Due Date</span>
                <span className="font-semibold text-foreground flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
                  {task.dueDate ? formatShortDate(task.dueDate) : 'Not set'}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block">Hours (Est / Act)</span>
                <span className="font-semibold text-foreground">
                  {task.estimatedHours ?? '—'}h / {task.actualHours ?? '—'}h
                </span>
              </div>
            </div>

            {/* Workflow Stages Pipeline */}
            <div className="space-y-2">
              <h4 className="font-sratome font-bold uppercase tracking-wider text-xs text-foreground">
                Workflow Stage Progression
              </h4>
              <div className="flex flex-wrap gap-2">
                {sortedStages.map((stage) => {
                  const isCurrent = stage.id === task.currentStageId;
                  return (
                    <div
                      key={stage.id}
                      className={`px-3 py-1.5 rounded-xl border text-[11px] font-semibold flex items-center gap-1.5 ${
                        isCurrent
                          ? 'bg-primary text-white border-primary shadow-sm'
                          : 'bg-background text-muted-foreground border-border/80'
                      }`}
                    >
                      <span>{stage.orderIndex}. {stage.name}</span>
                      {stage.requiresApproval && (
                        <span className="text-[9px] uppercase px-1 rounded bg-black/15">Gate</span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Inline Report Blocker Form */}
            {showReportBlocker && (
              <form
                noValidate
                onSubmit={(e) => void handleReportBlocker(e)}
                className="p-3.5 bg-background border border-[#C25B4E]/30 rounded-xl space-y-3"
              >
                <h5 className="font-bold text-foreground">Report Blocker Issue on Task</h5>
                {blockerApiError && <AlertBanner variant="error" message={blockerApiError} />}

                <Input
                  id="detail-blocker-title"
                  label="Blocker Title"
                  required
                  value={blockerTitle}
                  onChange={(e) => setBlockerTitle(e.target.value)}
                  error={blockerErrors.title}
                />

                <div className="space-y-1.5">
                  <label
                    htmlFor="detail-blocker-desc"
                    className="block font-sratome font-bold uppercase tracking-wider text-muted-foreground text-[11px]"
                  >
                    Description *
                  </label>
                  <textarea
                    id="detail-blocker-desc"
                    rows={2}
                    value={blockerDesc}
                    onChange={(e) => setBlockerDesc(e.target.value)}
                    className="w-full bg-card border border-border rounded-xl px-3 py-2 text-xs text-foreground"
                  />
                  <FormError message={blockerErrors.description} />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <select
                    aria-label="Blocker priority"
                    value={blockerPriority}
                    onChange={(e) => setBlockerPriority(e.target.value as IssuePriority)}
                    className="bg-card border border-border rounded-xl px-3 py-2 text-xs text-foreground"
                  >
                    {ISSUE_PRIORITY_VALUES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>

                  <Button type="submit" variant="danger" size="sm" isLoading={createMutation.isPending}>
                    Submit Blocker
                  </Button>
                </div>
              </form>
            )}

            {/* Attachments Section */}
            <TaskAttachmentsPanel
              taskId={task.id}
              attachments={task.attachments}
              onUploaded={() => detailQuery.refetch()}
            />

            {/* Task Issues */}
            <div className="space-y-2 pt-3 border-t border-border/60">
              <h4 className="font-sratome font-bold uppercase tracking-wider text-xs text-foreground">
                Reported Issues ({task.issues.length})
              </h4>
              {task.issues.length === 0 ? (
                <p className="text-muted-foreground">No issues reported for this task.</p>
              ) : (
                <div className="space-y-2">
                  {task.issues.map((iss) => (
                    <div
                      key={iss.id}
                      className="p-2.5 bg-background border border-border/70 rounded-xl flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-foreground truncate">{iss.title}</p>
                        <p className="text-[11px] text-muted-foreground truncate">
                          {iss.description}
                        </p>
                      </div>
                      <Badge variant={getStatusBadgeVariant(iss.status)}>{iss.status}</Badge>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Approvals & Activity */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-border/60">
              <div className="space-y-2">
                <h4 className="font-sratome font-bold uppercase tracking-wider text-xs text-foreground">
                  Approvals ({task.approvals.length})
                </h4>
                {task.approvals.length === 0 ? (
                  <p className="text-muted-foreground">No approval requests recorded.</p>
                ) : (
                  <div className="space-y-2">
                    {task.approvals.map((appr) => (
                      <div
                        key={appr.id}
                        className="p-2.5 bg-background border border-border/70 rounded-xl flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <CheckCircle2 className="w-3.5 h-3.5 text-primary shrink-0" />
                          <span className="text-foreground truncate">
                            Requested {formatDateTime(appr.requestedAt)}
                          </span>
                        </div>
                        <Badge variant={getStatusBadgeVariant(appr.status)}>{appr.status}</Badge>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <h4 className="font-sratome font-bold uppercase tracking-wider text-xs text-foreground">
                  Recent Activity ({task.activityLogs.length})
                </h4>
                {task.activityLogs.length === 0 ? (
                  <p className="text-muted-foreground">No task activity recorded.</p>
                ) : (
                  <div className="space-y-2 max-h-40 overflow-y-auto">
                    {task.activityLogs.slice(0, 8).map((log) => (
                      <div
                        key={log.id}
                        className="p-2 bg-background border border-border/70 rounded-xl flex items-start gap-2"
                      >
                        <Activity className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <p className="font-semibold text-foreground">{log.action}</p>
                          <p className="text-[10px] text-muted-foreground">
                            {formatDateTime(log.createdAt)}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
