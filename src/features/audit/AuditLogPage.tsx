import { Activity, Eye, Search, Shield } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge, type BadgeVariant } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { AlertBanner, FormError } from '../../components/ui/FormError';
import { LoadingIndicator } from '../../components/ui/LoadingIndicator';
import { Modal } from '../../components/ui/Modal';
import { ApiError } from '../../lib/apiClient';
import type { AuditActivityItem } from '../../types/workforce';
import { useAuth } from '../auth/useAuth';
import { formatDateTime } from '../dashboard/utils/formatters';
import { useUsersList } from '../users/useUsers';
import {
  AUDIT_ACTION_VALUES,
  AUDIT_ENTITY_TYPES,
  auditFilterSchema,
} from './auditSchemas';
import { useAuditLogs } from './useAuditLogs';

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordhash',
  'token',
  'tokenhash',
  'refreshtoken',
  'resettoken',
  'secret',
  'ipaddress',
  'storagepath',
]);

function redactObject(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(redactObject);
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const sanitized: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(record)) {
      if (SENSITIVE_KEYS.has(k.toLowerCase())) {
        sanitized[k] = '[REDACTED]';
      } else {
        sanitized[k] = redactObject(v);
      }
    }
    return sanitized;
  }
  return value;
}

function formatStateSnapshot(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      return JSON.stringify(redactObject(parsed), null, 2);
    } catch {
      return trimmed;
    }
  }
  return JSON.stringify(redactObject(raw), null, 2);
}

function getActionBadgeVariant(action: string): BadgeVariant {
  if (action.includes('DEACTIVATED') || action.includes('ISSUE_REPORTED')) return 'danger';
  if (action.includes('APPROVAL_ACTIONED') || action.includes('RESOLVED')) return 'success';
  if (action.includes('APPROVAL') || action.includes('ROLE_CHANGED')) return 'warning';
  if (action.includes('TASK') || action.includes('STAGE') || action.includes('STATUS')) {
    return 'brand';
  }
  return 'neutral';
}

function formatActionLabel(action: string): string {
  return action.replace(/_/g, ' ');
}

function formatActorName(item: AuditActivityItem): string {
  if (!item.actor) return 'System';
  const full = `${item.actor.firstName} ${item.actor.lastName}`.trim();
  return full || item.actor.email;
}

export function AuditLogPage() {
  const { user } = useAuth();
  const isManagerOrAdmin = user?.role === 'ADMIN' || user?.role === 'MANAGER';

  const [actionFilter, setActionFilter] = useState('');
  const [entityTypeFilter, setEntityTypeFilter] = useState('');
  const [actorIdFilter, setActorIdFilter] = useState('');
  const [entityIdInput, setEntityIdInput] = useState('');
  const [localSearch, setLocalSearch] = useState('');
  const [page, setPage] = useState(1);
  const [selectedEntry, setSelectedEntry] = useState<AuditActivityItem | null>(null);

  const entityIdValidation = useMemo(
    () => auditFilterSchema.safeParse({ entityId: entityIdInput }),
    [entityIdInput]
  );
  const entityIdError = entityIdValidation.success
    ? null
    : entityIdValidation.error.issues[0]?.message ?? 'Invalid Entity ID';

  const usersQuery = useUsersList({ page: 1, limit: 100 });
  const orgUsers = useMemo(
    () => usersQuery.data?.items ?? [],
    [usersQuery.data?.items]
  );

  const auditQuery = useAuditLogs(
    {
      page,
      limit: 20,
      action: actionFilter || undefined,
      entityType: isManagerOrAdmin && entityTypeFilter ? entityTypeFilter : undefined,
      actorId: isManagerOrAdmin && actorIdFilter ? actorIdFilter : undefined,
      entityId:
        entityIdValidation.success && entityIdInput.trim()
          ? entityIdInput.trim()
          : undefined,
    },
    { enabled: entityIdValidation.success }
  );

  const entries = useMemo(() => auditQuery.data?.items ?? [], [auditQuery.data?.items]);
  const pagination = auditQuery.data?.pagination;

  const visibleEntries = useMemo(() => {
    const q = localSearch.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter((entry) => {
      const actorStr = formatActorName(entry).toLowerCase();
      const actorEmail = entry.actor?.email.toLowerCase() ?? '';
      const taskTitle = entry.task?.title.toLowerCase() ?? '';
      const remarks = entry.remarks?.toLowerCase() ?? '';
      return (
        entry.action.toLowerCase().includes(q) ||
        entry.entityType.toLowerCase().includes(q) ||
        entry.entityId.toLowerCase().includes(q) ||
        actorStr.includes(q) ||
        actorEmail.includes(q) ||
        taskTitle.includes(q) ||
        remarks.includes(q)
      );
    });
  }, [entries, localSearch]);

  const handleResetFilters = () => {
    setActionFilter('');
    setEntityTypeFilter('');
    setActorIdFilter('');
    setEntityIdInput('');
    setLocalSearch('');
    setPage(1);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl font-bold text-foreground">
            Activity &amp; Audit Log
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            {isManagerOrAdmin
              ? `Organization-wide audit trail for ${user?.organization?.name ?? 'your workspace'}.`
              : 'Task activity history strictly scoped to tasks assigned to or created by you.'}
          </p>
        </div>

        <Badge variant={isManagerOrAdmin ? 'brand' : 'neutral'}>
          <Shield className="w-3.5 h-3.5 mr-1" aria-hidden="true" />
          {isManagerOrAdmin ? 'Organization Audit View' : 'My Task Activity Scope'}
        </Badge>
      </div>

      {/* Employee Scope Notice */}
      {!isManagerOrAdmin && (
        <AlertBanner
          variant="info"
          message="Employee access is strictly limited to activity on your assigned or created tasks. Organization-wide security audit events require Manager or Admin privileges."
        />
      )}

      {/* Filter Controls */}
      <Card className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Local page search */}
          <div className="relative">
            <label htmlFor="audit-local-search" className="sr-only">
              Search current page logs
            </label>
            <Search
              className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              id="audit-local-search"
              type="search"
              value={localSearch}
              onChange={(e) => setLocalSearch(e.target.value)}
              placeholder="Search actor, remarks, task..."
              className="w-full rounded-xl border border-border bg-background pl-9 pr-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
            />
          </div>

          {/* Action Filter */}
          <div>
            <label htmlFor="audit-action-filter" className="sr-only">
              Filter by action
            </label>
            <select
              id="audit-action-filter"
              value={actionFilter}
              onChange={(e) => {
                setActionFilter(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
            >
              <option value="">All Actions</option>
              {AUDIT_ACTION_VALUES.map((action) => (
                <option key={action} value={action}>
                  {formatActionLabel(action)}
                </option>
              ))}
            </select>
          </div>

          {/* Entity Type Filter (ADMIN / MANAGER only) */}
          {isManagerOrAdmin && (
            <div>
              <label htmlFor="audit-entity-type-filter" className="sr-only">
                Filter by entity type
              </label>
              <select
                id="audit-entity-type-filter"
                value={entityTypeFilter}
                onChange={(e) => {
                  setEntityTypeFilter(e.target.value);
                  setPage(1);
                }}
                className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
              >
                <option value="">All Entity Types</option>
                {AUDIT_ENTITY_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Actor Filter (ADMIN / MANAGER only) */}
          {isManagerOrAdmin && (
            <div>
              <label htmlFor="audit-actor-filter" className="sr-only">
                Filter by actor
              </label>
              <select
                id="audit-actor-filter"
                value={actorIdFilter}
                onChange={(e) => {
                  setActorIdFilter(e.target.value);
                  setPage(1);
                }}
                className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
              >
                <option value="">All Actors</option>
                {orgUsers.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.firstName} {member.lastName} ({member.role})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pt-2 border-t border-border/60">
          <div className="sm:w-80">
            <label
              htmlFor="audit-entity-id-filter"
              className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1"
            >
              Filter by Entity UUID (Optional)
            </label>
            <input
              id="audit-entity-id-filter"
              type="text"
              value={entityIdInput}
              onChange={(e) => {
                setEntityIdInput(e.target.value);
                setPage(1);
              }}
              placeholder="e.g. 123e4567-e89b-..."
              className="w-full rounded-xl border border-border bg-background px-3 py-1.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
            />
            <FormError message={entityIdError ?? undefined} />
          </div>

          <Button type="button" variant="ghost" size="sm" onClick={handleResetFilters}>
            Reset Filters
          </Button>
        </div>
      </Card>

      {/* Audit Entries */}
      {!entityIdValidation.success ? (
        <Card className="py-8 text-center">
          <p className="text-xs text-muted-foreground">
            Correct or clear the Entity UUID filter to query audit records.
          </p>
        </Card>
      ) : auditQuery.isLoading ? (
        <Card>
          <LoadingIndicator label="Loading audit trail..." />
        </Card>
      ) : auditQuery.isError ? (
        <Card className="space-y-4">
          <AlertBanner
            message={
              auditQuery.error instanceof ApiError
                ? auditQuery.error.message
                : 'Unable to load audit logs from the server.'
            }
            variant="error"
          />
          <div>
            <Button variant="outline" size="sm" onClick={() => void auditQuery.refetch()}>
              Retry
            </Button>
          </div>
        </Card>
      ) : visibleEntries.length === 0 ? (
        <Card className="py-12 text-center space-y-2">
          <div className="w-12 h-12 rounded-2xl bg-secondary/70 text-primary mx-auto flex items-center justify-center">
            <Activity className="w-6 h-6" aria-hidden="true" />
          </div>
          <h2 className="text-base font-bold text-foreground">No audit entries found</h2>
          <p className="text-sm text-muted-foreground max-w-md mx-auto">
            No matching activity records were returned for the selected filters.
          </p>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          {/* Mobile Cards */}
          <div className="md:hidden space-y-3">
            {visibleEntries.map((entry) => (
              <div
                key={entry.id}
                className="p-3.5 rounded-xl bg-background/80 border border-border/70 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant={getActionBadgeVariant(entry.action)}>
                      {formatActionLabel(entry.action)}
                    </Badge>
                    <Badge variant="neutral">{entry.entityType}</Badge>
                  </div>
                  <span className="text-[11px] text-muted-foreground shrink-0">
                    {formatDateTime(entry.createdAt)}
                  </span>
                </div>

                <p className="text-xs font-semibold text-foreground">
                  Actor: {formatActorName(entry)}
                </p>

                {entry.task?.title && (
                  <p className="text-xs text-muted-foreground">Task: {entry.task.title}</p>
                )}

                {entry.remarks && (
                  <p className="text-xs text-muted-foreground line-clamp-2">{entry.remarks}</p>
                )}

                <div className="flex justify-end">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setSelectedEntry(entry)}
                  >
                    <Eye className="w-3.5 h-3.5 mr-1" aria-hidden="true" />
                    Inspect
                  </Button>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-border/70 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  <th className="py-3 pr-4">Timestamp</th>
                  <th className="py-3 pr-4">Actor</th>
                  <th className="py-3 pr-4">Action</th>
                  <th className="py-3 pr-4">Entity</th>
                  <th className="py-3 pr-4">Details / Remarks</th>
                  <th className="py-3 text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50 text-xs">
                {visibleEntries.map((entry) => (
                  <tr key={entry.id} className="hover:bg-secondary/30 transition-colors">
                    <td className="py-3 pr-4 whitespace-nowrap text-muted-foreground">
                      {formatDateTime(entry.createdAt)}
                    </td>
                    <td className="py-3 pr-4">
                      <p className="font-semibold text-foreground">{formatActorName(entry)}</p>
                      {entry.actor && (
                        <p className="text-[11px] text-muted-foreground">{entry.actor.role}</p>
                      )}
                    </td>
                    <td className="py-3 pr-4 whitespace-nowrap">
                      <Badge variant={getActionBadgeVariant(entry.action)}>
                        {formatActionLabel(entry.action)}
                      </Badge>
                    </td>
                    <td className="py-3 pr-4">
                      <p className="font-semibold text-foreground">{entry.entityType}</p>
                      <p className="text-[11px] text-muted-foreground truncate max-w-[180px]">
                        {entry.task?.title ?? entry.entityId}
                      </p>
                    </td>
                    <td className="py-3 pr-4 text-muted-foreground max-w-[260px] truncate">
                      {entry.remarks ?? '—'}
                    </td>
                    <td className="py-3 text-right whitespace-nowrap">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setSelectedEntry(entry)}
                      >
                        <Eye className="w-3.5 h-3.5 mr-1" aria-hidden="true" />
                        Inspect
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Pagination */}
      {pagination && pagination.totalPages > 1 && (
        <div className="flex items-center justify-between pt-2">
          <p className="text-xs text-muted-foreground">
            Page {pagination.page} of {pagination.totalPages} ({pagination.total} entries)
          </p>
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
              onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
            >
              Next
            </Button>
          </div>
        </div>
      )}

      {/* Audit Detail Modal */}
      <Modal
        isOpen={Boolean(selectedEntry)}
        onClose={() => setSelectedEntry(null)}
        title="Audit Entry Details"
        subtitle={
          selectedEntry
            ? `${selectedEntry.entityType} • ${formatActionLabel(selectedEntry.action)}`
            : undefined
        }
        maxWidthClassName="max-w-lg"
      >
        {selectedEntry && (
          <div className="space-y-4 text-xs sm:text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={getActionBadgeVariant(selectedEntry.action)}>
                {formatActionLabel(selectedEntry.action)}
              </Badge>
              <Badge variant="neutral">{selectedEntry.entityType}</Badge>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-secondary/40 border border-border/60">
                <p className="font-semibold text-muted-foreground">Actor</p>
                <p className="font-bold text-foreground mt-0.5">
                  {formatActorName(selectedEntry)}
                </p>
                {selectedEntry.actor && (
                  <p className="text-muted-foreground">{selectedEntry.actor.email}</p>
                )}
              </div>
              <div className="p-3 rounded-xl bg-secondary/40 border border-border/60">
                <p className="font-semibold text-muted-foreground">Recorded At</p>
                <p className="font-bold text-foreground mt-0.5">
                  {formatDateTime(selectedEntry.createdAt)}
                </p>
                <p className="text-muted-foreground truncate">
                  Target: {selectedEntry.task?.title ?? selectedEntry.entityId}
                </p>
              </div>
            </div>

            {selectedEntry.remarks && (
              <div className="p-3 rounded-xl bg-card border border-border/60 text-xs">
                <p className="font-semibold text-muted-foreground mb-1">Remarks</p>
                <p className="text-foreground break-words">{selectedEntry.remarks}</p>
              </div>
            )}

            {formatStateSnapshot(selectedEntry.previousState) && (
              <div className="space-y-1 text-xs">
                <p className="font-semibold text-muted-foreground">Previous State</p>
                <pre className="p-3 rounded-xl bg-secondary/50 border border-border/60 overflow-x-auto text-[11px] text-foreground">
                  {formatStateSnapshot(selectedEntry.previousState)}
                </pre>
              </div>
            )}

            {formatStateSnapshot(selectedEntry.newState) && (
              <div className="space-y-1 text-xs">
                <p className="font-semibold text-muted-foreground">New State</p>
                <pre className="p-3 rounded-xl bg-secondary/50 border border-border/60 overflow-x-auto text-[11px] text-foreground">
                  {formatStateSnapshot(selectedEntry.newState)}
                </pre>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
