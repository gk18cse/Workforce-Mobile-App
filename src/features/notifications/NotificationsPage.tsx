import { useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  CheckCheck,
  CheckCircle2,
  ClipboardList,
  Info,
  MailOpen,
  ShieldCheck,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Badge, type BadgeVariant } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { AlertBanner } from '../../components/ui/FormError';
import { LoadingIndicator } from '../../components/ui/LoadingIndicator';
import { Modal } from '../../components/ui/Modal';
import { useToast } from '../../components/ui/useToast';
import { ApiError } from '../../lib/apiClient';
import type { UserRole } from '../../types/auth';
import type { NotificationItem } from '../../types/workforce';
import { useAuth } from '../auth/useAuth';
import { formatDateTime } from '../dashboard/utils/formatters';
import { useNotificationsCenter } from './useNotifications';

type ReadFilter = 'ALL' | 'UNREAD' | 'READ';

function getNotificationBadgeVariant(type: string): BadgeVariant {
  switch (type) {
    case 'ISSUE_REPORTED':
      return 'danger';
    case 'APPROVAL_REQUESTED':
      return 'warning';
    case 'APPROVAL_ACTIONED':
    case 'ISSUE_RESOLVED':
      return 'success';
    case 'TASK_ASSIGNED':
      return 'brand';
    default:
      return 'neutral';
  }
}

function formatNotificationTypeLabel(type: string): string {
  return type.replace(/_/g, ' ');
}

function getNotificationIcon(type: string) {
  switch (type) {
    case 'ISSUE_REPORTED':
      return <AlertTriangle className="w-4 h-4 text-[#C25B4E] shrink-0" aria-hidden="true" />;
    case 'ISSUE_RESOLVED':
    case 'APPROVAL_ACTIONED':
      return <CheckCircle2 className="w-4 h-4 text-[#2E7D5E] shrink-0" aria-hidden="true" />;
    case 'APPROVAL_REQUESTED':
      return <ShieldCheck className="w-4 h-4 text-[#C88A2E] shrink-0" aria-hidden="true" />;
    case 'TASK_ASSIGNED':
      return <ClipboardList className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />;
    default:
      return <Info className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />;
  }
}

function resolveNotificationTarget(
  item: NotificationItem,
  role?: UserRole
): { path: string; label: string } | null {
  const entity = item.entityType?.toLowerCase();
  if (!entity) return null;

  if (entity === 'task' || entity === 'attachment' || entity === 'taskattachment') {
    return { path: '/tasks', label: 'Open Tasks' };
  }
  if (entity === 'issue') {
    return { path: '/issues', label: 'Open Issues' };
  }
  if (entity === 'project') {
    return { path: '/projects', label: 'Open Projects' };
  }
  if (entity === 'approval') {
    if (role === 'ADMIN' || role === 'MANAGER') {
      return { path: '/approvals', label: 'Open Approvals' };
    }
    return { path: '/tasks', label: 'View My Tasks' };
  }
  return null;
}

export function NotificationsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { showSuccess, showError } = useToast();

  const [readFilter, setReadFilter] = useState<ReadFilter>('ALL');
  const [page, setPage] = useState(1);
  const [viewingItem, setViewingItem] = useState<NotificationItem | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Track in-flight IDs synchronously to prevent duplicate submissions on rapid clicks.
  const pendingIdsRef = useRef<Set<string>>(new Set());
  const [pendingIdsState, setPendingIdsState] = useState<string[]>([]);

  const isReadParam =
    readFilter === 'UNREAD' ? 'false' : readFilter === 'READ' ? 'true' : undefined;

  const listQuery = useNotificationsCenter({
    page,
    limit: 15,
    isRead: isReadParam,
  });
  const { markReadMutation, markAllReadMutation } = listQuery;

  const items = useMemo(() => listQuery.data?.items ?? [], [listQuery.data?.items]);
  const unreadCount = listQuery.data?.unreadCount ?? 0;
  const pagination = listQuery.data?.pagination;

  const handleMarkRead = async (item: NotificationItem) => {
    if (item.isRead || pendingIdsRef.current.has(item.id) || markReadMutation.isPending) {
      return;
    }

    pendingIdsRef.current.add(item.id);
    setPendingIdsState(Array.from(pendingIdsRef.current));
    setActionError(null);

    try {
      const response = await markReadMutation.mutateAsync(item.id);
      if (viewingItem?.id === item.id) {
        setViewingItem(response.notification);
      }
      showSuccess('Notification marked as read.');
    } catch (error) {
      const msg = error instanceof ApiError ? error.message : 'Unable to mark notification read.';
      setActionError(msg);
      showError(msg);
    } finally {
      pendingIdsRef.current.delete(item.id);
      setPendingIdsState(Array.from(pendingIdsRef.current));
    }
  };

  const handleMarkAllRead = async () => {
    if (unreadCount === 0 || markAllReadMutation.isPending) {
      return;
    }
    setActionError(null);

    try {
      const res = await markAllReadMutation.mutateAsync();
      const updated = res.updatedCount ?? 0;
      if (viewingItem && !viewingItem.isRead) {
        setViewingItem({
          ...viewingItem,
          isRead: true,
          readAt: new Date().toISOString(),
        });
      }
      showSuccess(
        updated > 0
          ? `Marked ${updated} notification${updated === 1 ? '' : 's'} as read.`
          : 'All notifications are already read.'
      );
    } catch (error) {
      const msg = error instanceof ApiError ? error.message : 'Unable to mark all read.';
      setActionError(msg);
      showError(msg);
    }
  };

  const handleOpenRelated = async (item: NotificationItem) => {
    const target = resolveNotificationTarget(item, user?.role);
    if (!target) return;
    if (!item.isRead && !pendingIdsRef.current.has(item.id)) {
      await handleMarkRead(item);
    }
    setViewingItem(null);
    navigate(target.path);
  };

  return (
    <div className="space-y-6">
      {/* Header & Bulk Action */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="font-serif text-2xl sm:text-3xl font-bold text-foreground">
              Notifications Center
            </h1>
            <Badge variant={unreadCount > 0 ? 'brand' : 'neutral'}>
              {unreadCount} unread
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Personal inbox scoped strictly to your account inside{' '}
            <span className="font-semibold text-foreground">
              {user?.organization?.name ?? 'your organization'}
            </span>
            .
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          disabled={unreadCount === 0 || markAllReadMutation.isPending}
          isLoading={markAllReadMutation.isPending}
          onClick={() => void handleMarkAllRead()}
        >
          <CheckCheck className="w-4 h-4 mr-1.5" aria-hidden="true" />
          Mark all read
        </Button>
      </div>

      {/* Filter Bar */}
      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Notification filter">
            {(
              [
                { value: 'ALL', label: 'All' },
                { value: 'UNREAD', label: `Unread (${unreadCount})` },
                { value: 'READ', label: 'Read' },
              ] as const
            ).map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => {
                  setReadFilter(option.value);
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                  readFilter === option.value
                    ? 'bg-primary text-white shadow-neu-sm'
                    : 'bg-secondary/60 text-muted-foreground hover:text-foreground'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>

          <p className="text-xs text-muted-foreground">
            {pagination ? `${pagination.total} total notification(s)` : 'Live inbox'}
          </p>
        </div>
      </Card>

      {actionError && <AlertBanner message={actionError} variant="error" />}

      {/* Notifications List */}
      {listQuery.isLoading ? (
        <Card>
          <LoadingIndicator label="Loading notifications..." />
        </Card>
      ) : listQuery.isError ? (
        <Card className="space-y-4">
          <AlertBanner
            message={
              listQuery.error instanceof ApiError
                ? listQuery.error.message
                : 'Unable to load notifications from the server.'
            }
            variant="error"
          />
          <div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void queryClient.invalidateQueries({
                  queryKey: ['notifications', user?.organizationId ?? 'anon', user?.id ?? 'anon'],
                });
                void listQuery.refetch();
              }}
            >
              Retry
            </Button>
          </div>
        </Card>
      ) : items.length === 0 ? (
        <Card className="py-12 text-center space-y-2">
          <div className="w-12 h-12 rounded-2xl bg-secondary/70 text-primary mx-auto flex items-center justify-center">
            <Bell className="w-6 h-6" aria-hidden="true" />
          </div>
          <h2 className="text-base font-bold text-foreground">
            {readFilter === 'UNREAD'
              ? 'No unread notifications'
              : readFilter === 'READ'
                ? 'No read notifications yet'
                : 'Your inbox is clear'}
          </h2>
          <p className="text-sm text-muted-foreground max-w-md mx-auto">
            {readFilter === 'ALL'
              ? 'Task assignments, approval requests, and issue updates will appear here.'
              : 'Try switching back to the All filter to inspect every notification.'}
          </p>
        </Card>
      ) : (
        <div className="space-y-3">
          {items.map((item) => {
            const target = resolveNotificationTarget(item, user?.role);
            const isItemBusy = pendingIdsState.includes(item.id);
            return (
              <Card
                key={item.id}
                className={`transition-all ${
                  item.isRead
                    ? 'opacity-90'
                    : 'border-l-4 border-l-primary bg-primary/[0.03]'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex items-center flex-wrap gap-2">
                      {!item.isRead && (
                        <span
                          className="w-2 h-2 rounded-full bg-primary shrink-0"
                          aria-label="Unread notification"
                        />
                      )}
                      {getNotificationIcon(item.type)}
                      <h2 className="text-sm font-bold text-foreground break-words">
                        {item.title}
                      </h2>
                      <Badge variant={getNotificationBadgeVariant(item.type)}>
                        {formatNotificationTypeLabel(item.type)}
                      </Badge>
                      <Badge variant={item.isRead ? 'neutral' : 'brand'}>
                        {item.isRead ? 'Read' : 'Unread'}
                      </Badge>
                    </div>

                    <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed break-words">
                      {item.message}
                    </p>

                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground pt-1">
                      <span>Received: {formatDateTime(item.createdAt)}</span>
                      {item.readAt && <span>Read: {formatDateTime(item.readAt)}</span>}
                      {item.entityType && <span>Entity: {item.entityType}</span>}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setViewingItem(item)}
                    >
                      Details
                    </Button>
                    {target && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => void handleOpenRelated(item)}
                      >
                        {target.label}
                        <ArrowUpRight className="w-3.5 h-3.5 ml-1" aria-hidden="true" />
                      </Button>
                    )}
                    {!item.isRead && (
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        disabled={isItemBusy || markReadMutation.isPending}
                        isLoading={isItemBusy}
                        onClick={() => void handleMarkRead(item)}
                      >
                        <MailOpen className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                        Mark read
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {pagination && pagination.totalPages > 1 && (
        <div className="flex items-center justify-between pt-2">
          <p className="text-xs text-muted-foreground">
            Page {pagination.page} of {pagination.totalPages} ({pagination.total} notifications)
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

      {/* Notification Detail Modal */}
      <Modal
        isOpen={Boolean(viewingItem)}
        onClose={() => setViewingItem(null)}
        title="Notification Detail"
        subtitle={viewingItem ? formatNotificationTypeLabel(viewingItem.type) : undefined}
        maxWidthClassName="max-w-lg"
      >
        {viewingItem && (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={getNotificationBadgeVariant(viewingItem.type)}>
                {formatNotificationTypeLabel(viewingItem.type)}
              </Badge>
              <Badge variant={viewingItem.isRead ? 'neutral' : 'brand'}>
                {viewingItem.isRead ? 'Read' : 'Unread'}
              </Badge>
              {viewingItem.entityType && (
                <Badge variant="neutral">{viewingItem.entityType}</Badge>
              )}
            </div>

            <div className="p-3.5 rounded-xl bg-secondary/40 border border-border/60 space-y-1.5">
              <p className="font-bold text-foreground">{viewingItem.title}</p>
              <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                {viewingItem.message}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-card border border-border/60">
                <p className="font-semibold text-muted-foreground">Received</p>
                <p className="text-foreground mt-0.5">{formatDateTime(viewingItem.createdAt)}</p>
              </div>
              <div className="p-3 rounded-xl bg-card border border-border/60">
                <p className="font-semibold text-muted-foreground">Read At</p>
                <p className="text-foreground mt-0.5">
                  {viewingItem.readAt ? formatDateTime(viewingItem.readAt) : 'Not yet read'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-border/60">
              {!viewingItem.isRead && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={
                    pendingIdsState.includes(viewingItem.id) || markReadMutation.isPending
                  }
                  onClick={() => void handleMarkRead(viewingItem)}
                >
                  Mark read
                </Button>
              )}
              {resolveNotificationTarget(viewingItem, user?.role) && (
                <Button
                  type="button"
                  variant="primary"
                  onClick={() => void handleOpenRelated(viewingItem)}
                >
                  {resolveNotificationTarget(viewingItem, user?.role)?.label}
                  <ArrowUpRight className="w-4 h-4 ml-1" aria-hidden="true" />
                </Button>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
