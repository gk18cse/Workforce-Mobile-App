import {
  CheckCircle2,
  Eye,
  GitBranch,
  Search,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { AlertBanner, FormError } from '../../components/ui/FormError';
import { LoadingIndicator } from '../../components/ui/LoadingIndicator';
import { Modal } from '../../components/ui/Modal';
import { useToast } from '../../components/ui/useToast';
import { ApiError } from '../../lib/apiClient';
import type { ApprovalItem, ApprovalStatus } from '../../types/workforce';
import { formatDateTime, getStatusBadgeVariant } from '../dashboard/utils/formatters';
import { APPROVAL_STATUS_VALUES, approvalDecisionSchema } from './approvalsSchemas';
import { useApprovalMutations, useApprovalsList } from './useApprovals';

export function ApprovalsPage() {
  const navigate = useNavigate();
  const { showSuccess, showError } = useToast();

  const [statusFilter, setStatusFilter] = useState<'ALL' | ApprovalStatus>('PENDING');
  const [localSearch, setLocalSearch] = useState('');
  const [page, setPage] = useState(1);

  const approvalsQuery = useApprovalsList({
    page,
    limit: 20,
    status: statusFilter === 'ALL' ? undefined : statusFilter,
  });
  const { decideMutation } = useApprovalMutations();

  // Detail modal
  const [viewingApproval, setViewingApproval] = useState<ApprovalItem | null>(null);

  // Decision modal
  const [decidingApproval, setDecidingApproval] = useState<ApprovalItem | null>(null);
  const [decision, setDecision] = useState<'APPROVED' | 'REJECTED'>('APPROVED');
  const [comments, setComments] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);

  const approvals = useMemo(
    () => approvalsQuery.data?.items ?? [],
    [approvalsQuery.data?.items]
  );
  const pagination = approvalsQuery.data?.pagination;

  const visibleApprovals = useMemo(() => {
    const q = localSearch.trim().toLowerCase();
    if (!q) return approvals;
    return approvals.filter(
      (item) =>
        item.task.title.toLowerCase().includes(q) ||
        item.stage.name.toLowerCase().includes(q) ||
        `${item.requester.firstName} ${item.requester.lastName}`.toLowerCase().includes(q)
    );
  }, [approvals, localSearch]);

  const openDecisionModal = (item: ApprovalItem, initialDecision: 'APPROVED' | 'REJECTED') => {
    setDecidingApproval(item);
    setDecision(initialDecision);
    setComments('');
    setFormError(null);
    setApiError(null);
  };

  const handleDecisionSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!decidingApproval || decideMutation.isPending) return;

    setFormError(null);
    setApiError(null);

    const parsed = approvalDecisionSchema.safeParse({
      decision,
      comments,
    });

    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Invalid approval decision input.');
      return;
    }

    try {
      const res = await decideMutation.mutateAsync({
        id: decidingApproval.id,
        payload: {
          decision: parsed.data.decision,
          comments: parsed.data.comments ? parsed.data.comments : null,
        },
      });
      if (viewingApproval?.id === res.approval.id) {
        setViewingApproval(res.approval);
      }
      setDecidingApproval(null);
      showSuccess(
        res.approval.status === 'APPROVED' ? 'Stage Approved' : 'Stage Rejected',
        `Approval updated and "${res.approval.task.title}" transitioned to ${res.approval.task.status}.`
      );
    } catch (error) {
      const msg =
        error instanceof ApiError
          ? error.message
          : 'Unable to process approval decision. Please retry.';
      setApiError(msg);
      showError('Decision Failed', msg);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 sm:p-6 bg-card border border-border/80 rounded-2xl shadow-neu">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-sans font-extrabold text-foreground tracking-tight">
              Approval Queue & Sign-Offs
            </h1>
            <Badge variant="amber">
              <ShieldCheck className="w-3.5 h-3.5 mr-1" aria-hidden="true" />
              {pagination?.total ?? approvals.length} Records
            </Badge>
          </div>
          <p className="text-xs sm:text-sm text-muted-foreground mt-1">
            Review workflow stage gates, inspect linked tasks, and approve or reject with audit comments.
          </p>
        </div>

        <Button variant="outline" size="sm" onClick={() => void approvalsQuery.refetch()}>
          Refresh Queue
        </Button>
      </div>

      {/* Filter Bar */}
      <Card className="p-4 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search
              className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="text"
              aria-label="Filter loaded approvals"
              value={localSearch}
              onChange={(event) => setLocalSearch(event.target.value)}
              placeholder="Filter loaded requests by task, stage, or requester..."
              className="w-full bg-background border border-border rounded-xl pl-9 pr-4 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary shadow-neu-inset"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-muted-foreground font-semibold">Status:</span>
            {(['PENDING', 'APPROVED', 'REJECTED', 'ALL'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => {
                  setStatusFilter(st);
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-xl font-semibold transition-all cursor-pointer ${
                  statusFilter === st
                    ? 'bg-primary text-white shadow-sm'
                    : 'bg-background text-muted-foreground border border-border hover:text-foreground'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>
      </Card>

      {/* Queue Content */}
      {approvalsQuery.isLoading ? (
        <LoadingIndicator label="Loading approval requests..." />
      ) : approvalsQuery.isError ? (
        <AlertBanner
          variant="error"
          title="Unable to load approvals"
          message={
            approvalsQuery.error instanceof Error
              ? approvalsQuery.error.message
              : 'Failed to retrieve approvals queue.'
          }
        >
          <Button variant="outline" size="sm" onClick={() => void approvalsQuery.refetch()}>
            Retry
          </Button>
        </AlertBanner>
      ) : visibleApprovals.length === 0 ? (
        <Card className="p-8 text-center">
          <CheckCircle2 className="w-10 h-10 text-[#2E7D5E] mx-auto mb-2" aria-hidden="true" />
          <p className="text-sm font-semibold text-foreground">
            No {statusFilter === 'ALL' ? '' : `${statusFilter.toLowerCase()} `}approvals found
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            Approval requests appear automatically when tasks enter approval-gated workflow stages.
          </p>
        </Card>
      ) : (
        <>
          <div className="space-y-4">
            {visibleApprovals.map((item) => {
              const isPending = item.status === 'PENDING';
              const isTaskBlocked = item.task.status === 'BLOCKED';
              return (
                <Card key={item.id} className="space-y-3">
                  <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={getStatusBadgeVariant(item.status)}>{item.status}</Badge>
                        <Badge variant="brand">
                          <GitBranch className="w-3 h-3 mr-1" aria-hidden="true" />
                          {item.stage.name}
                        </Badge>
                        <Badge variant={getStatusBadgeVariant(item.task.status)}>
                          Task: {item.task.status}
                        </Badge>
                        {item.stage.isFinal && <Badge variant="success">Final Stage</Badge>}
                      </div>

                      <h3 className="font-bold text-sm text-foreground">{item.task.title}</h3>
                      <p className="text-xs text-muted-foreground">
                        Requested by{' '}
                        <span className="font-semibold text-foreground">
                          {item.requester.firstName} {item.requester.lastName}
                        </span>{' '}
                        ({item.requester.role}) • {formatDateTime(item.requestedAt)}
                      </p>

                      {item.comments && (
                        <p className="text-xs text-foreground bg-background p-2.5 rounded-xl border border-border/70">
                          {item.comments}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setViewingApproval(item)}
                        aria-label={`Inspect approval for ${item.task.title}`}
                      >
                        <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                        Details
                      </Button>

                      {isPending && (
                        <>
                          <Button
                            variant="success"
                            size="sm"
                            disabled={decideMutation.isPending}
                            onClick={() => openDecisionModal(item, 'APPROVED')}
                            aria-label={`Approve ${item.task.title}`}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            Approve
                          </Button>
                          <Button
                            variant="danger"
                            size="sm"
                            disabled={decideMutation.isPending}
                            onClick={() => openDecisionModal(item, 'REJECTED')}
                            aria-label={`Reject ${item.task.title}`}
                          >
                            <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                            Reject
                          </Button>
                        </>
                      )}
                    </div>
                  </div>

                  {isPending && isTaskBlocked && (
                    <AlertBanner
                      variant="warning"
                      message="This task is currently BLOCKED by an open issue. Resolving blockers is required before approval can succeed."
                    />
                  )}

                  {item.approver && (
                    <div className="pt-2 border-t border-border/60 text-[11px] text-muted-foreground">
                      Actioned by {item.approver.firstName} {item.approver.lastName} on{' '}
                      {formatDateTime(item.actionedAt)}
                    </div>
                  )}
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

      {/* Detail Modal */}
      <Modal
        isOpen={Boolean(viewingApproval)}
        onClose={() => setViewingApproval(null)}
        title={viewingApproval?.task.title ?? 'Approval Details'}
        subtitle={
          viewingApproval
            ? `Stage: ${viewingApproval.stage.name} • Status: ${viewingApproval.status}`
            : undefined
        }
        icon={<ShieldCheck className="w-4 h-4" aria-hidden="true" />}
      >
        {viewingApproval && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap gap-2">
              <Badge variant={getStatusBadgeVariant(viewingApproval.status)}>
                {viewingApproval.status}
              </Badge>
              <Badge variant={getStatusBadgeVariant(viewingApproval.task.status)}>
                Task Status: {viewingApproval.task.status}
              </Badge>
              <Badge variant="neutral">Task v{viewingApproval.task.version}</Badge>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 bg-background border border-border/60 rounded-2xl">
              <div>
                <span className="text-muted-foreground block">Requester</span>
                <span className="font-semibold text-foreground">
                  {viewingApproval.requester.firstName} {viewingApproval.requester.lastName}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block">Requested At</span>
                <span className="font-semibold text-foreground">
                  {formatDateTime(viewingApproval.requestedAt)}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block">Reviewer / Approver</span>
                <span className="font-semibold text-foreground">
                  {viewingApproval.approver
                    ? `${viewingApproval.approver.firstName} ${viewingApproval.approver.lastName}`
                    : 'Awaiting decision'}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block">Actioned At</span>
                <span className="font-semibold text-foreground">
                  {formatDateTime(viewingApproval.actionedAt)}
                </span>
              </div>
            </div>

            {viewingApproval.comments && (
              <div className="p-3 bg-background border border-border/70 rounded-xl space-y-1">
                <span className="font-bold text-foreground block">Decision Notes</span>
                <p className="text-muted-foreground whitespace-pre-wrap">
                  {viewingApproval.comments}
                </p>
              </div>
            )}

            <div className="flex flex-wrap justify-between gap-2 pt-2">
              <Button variant="outline" size="sm" onClick={() => navigate('/tasks')}>
                Go to Tasks
              </Button>
              <div className="flex gap-2">
                {viewingApproval.status === 'PENDING' && (
                  <>
                    <Button
                      variant="success"
                      size="sm"
                      onClick={() => openDecisionModal(viewingApproval, 'APPROVED')}
                    >
                      Approve
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => openDecisionModal(viewingApproval, 'REJECTED')}
                    >
                      Reject
                    </Button>
                  </>
                )}
                <Button variant="primary" size="sm" onClick={() => setViewingApproval(null)}>
                  Close
                </Button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Decision Confirmation Modal */}
      <Modal
        isOpen={Boolean(decidingApproval)}
        onClose={() => setDecidingApproval(null)}
        title={decision === 'APPROVED' ? 'Approve Workflow Stage' : 'Reject Workflow Stage'}
        subtitle={
          decidingApproval
            ? `${decidingApproval.task.title} — Stage: ${decidingApproval.stage.name}`
            : undefined
        }
        icon={
          decision === 'APPROVED' ? (
            <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
          ) : (
            <XCircle className="w-4 h-4" aria-hidden="true" />
          )
        }
      >
        <form noValidate onSubmit={(e) => void handleDecisionSubmit(e)} className="space-y-4">
          {apiError && <AlertBanner variant="error" message={apiError} />}

          <div className="space-y-1.5">
            <label
              htmlFor="approval-decision-select"
              className="block font-sratome font-bold uppercase tracking-wider text-muted-foreground text-[11px]"
            >
              Decision
            </label>
            <select
              id="approval-decision-select"
              value={decision}
              onChange={(e) => {
                setDecision(e.target.value as 'APPROVED' | 'REJECTED');
                setFormError(null);
              }}
              className="w-full bg-background border border-border rounded-xl px-3 py-2.5 text-xs text-foreground focus:outline-none focus:border-primary"
            >
              {APPROVAL_STATUS_VALUES.filter((s) => s !== 'PENDING').map((val) => (
                <option key={val} value={val}>
                  {val}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="approval-decision-comments"
              className="block font-sratome font-bold uppercase tracking-wider text-muted-foreground text-[11px]"
            >
              {decision === 'REJECTED' ? 'Rejection Reason *' : 'Comments (Optional)'}
            </label>
            <textarea
              id="approval-decision-comments"
              rows={3}
              placeholder={
                decision === 'REJECTED'
                  ? 'Explain required corrections before resubmission...'
                  : 'Optional approval notes...'
              }
              value={comments}
              onChange={(e) => setComments(e.target.value)}
              className="w-full bg-background border border-border rounded-xl px-3.5 py-2.5 text-xs text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:border-primary"
            />
            <FormError message={formError} />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setDecidingApproval(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant={decision === 'APPROVED' ? 'success' : 'danger'}
              disabled={decideMutation.isPending}
              isLoading={decideMutation.isPending}
            >
              {decision === 'APPROVED' ? 'Confirm Approval' : 'Confirm Rejection'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export default ApprovalsPage;
