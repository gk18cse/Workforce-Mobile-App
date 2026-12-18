import {
  Calendar,
  Clock,
  LogIn,
  LogOut,
  RefreshCw,
  UserCheck,
  Users,
} from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/Card';
import { AlertBanner, FormError } from '../../components/ui/FormError';
import { Input } from '../../components/ui/Input';
import { LoadingIndicator } from '../../components/ui/LoadingIndicator';
import { useToast } from '../../components/ui/useToast';
import { ApiError } from '../../lib/apiClient';
import { useAuth } from '../auth/useAuth';
import { formatDateTime, formatDurationMinutes } from '../dashboard/utils/formatters';
import { useUsersList } from '../users/useUsers';
import { attendanceActionSchema, attendanceDateRangeSchema } from './attendanceSchemas';
import { useAttendanceHistory, useAttendanceMutations, useTodayAttendance } from './useAttendance';

function getBrowserTimezone(fallback: string): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || fallback || 'UTC';
  } catch {
    return fallback || 'UTC';
  }
}

export function AttendancePage() {
  const { user } = useAuth();
  const { showSuccess, showError } = useToast();
  const isManagerOrAdmin = user?.role === 'ADMIN' || user?.role === 'MANAGER';

  const defaultTimezone = getBrowserTimezone(user?.timezone ?? 'UTC');

  // Action form state
  const [notes, setNotes] = useState('');
  const [timezone, setTimezone] = useState(defaultTimezone);
  const [actionErrors, setActionErrors] = useState<Record<string, string>>({});
  const [actionApiError, setActionApiError] = useState<string | null>(null);

  // History filter state
  const [selectedUserId, setSelectedUserId] = useState('ALL');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [page, setPage] = useState(1);

  const dateValidation = useMemo(
    () => attendanceDateRangeSchema.safeParse({ startDate, endDate }),
    [startDate, endDate]
  );
  const dateRangeError = dateValidation.success
    ? null
    : dateValidation.error.issues[0]?.message ?? 'Invalid date range';

  const todayQuery = useTodayAttendance();
  const historyQuery = useAttendanceHistory(
    {
      page,
      limit: 20,
      userId: isManagerOrAdmin && selectedUserId !== 'ALL' ? selectedUserId : undefined,
      startDate: startDate ? new Date(`${startDate}T00:00:00.000Z`).toISOString() : undefined,
      endDate: endDate ? new Date(`${endDate}T23:59:59.999Z`).toISOString() : undefined,
    },
    { enabled: dateValidation.success }
  );

  // Only ADMIN/MANAGER can access GET /users for employee selector.
  const usersQuery = useUsersList({ page: 1, limit: 100 });
  const { checkInMutation, checkOutMutation } = useAttendanceMutations();

  const today = todayQuery.data;
  const historyItems = historyQuery.data?.items ?? [];
  const pagination = historyQuery.data?.pagination;
  const orgUsers = usersQuery.data?.items ?? [];

  const isMutating = checkInMutation.isPending || checkOutMutation.isPending;

  const handleCheckIn = async (event: FormEvent) => {
    event.preventDefault();
    if (isMutating || today?.isCheckedIn) return;

    setActionErrors({});
    setActionApiError(null);

    const parsed = attendanceActionSchema.safeParse({
      timezone,
      notes,
    });

    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!nextErrors[key]) nextErrors[key] = issue.message;
      }
      setActionErrors(nextErrors);
      return;
    }

    try {
      await checkInMutation.mutateAsync({
        timezone: parsed.data.timezone,
        notes: parsed.data.notes ? parsed.data.notes : null,
      });
      setNotes('');
      showSuccess('Checked In', 'Your active attendance session has started.');
    } catch (error) {
      const msg =
        error instanceof ApiError ? error.message : 'Unable to check in. Please try again.';
      setActionApiError(msg);
      showError('Check-In Failed', msg);
    }
  };

  const handleCheckOut = async () => {
    if (isMutating || !today?.isCheckedIn) return;

    setActionErrors({});
    setActionApiError(null);

    const parsed = attendanceActionSchema.safeParse({ notes });
    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!nextErrors[key]) nextErrors[key] = issue.message;
      }
      setActionErrors(nextErrors);
      return;
    }

    try {
      const res = await checkOutMutation.mutateAsync({
        notes: parsed.data.notes ? parsed.data.notes : undefined,
      });
      setNotes('');
      showSuccess(
        'Checked Out',
        `Session completed (${formatDurationMinutes(res.session.durationMinutes ?? 0)} logged).`
      );
    } catch (error) {
      const msg =
        error instanceof ApiError ? error.message : 'Unable to check out. Please try again.';
      setActionApiError(msg);
      showError('Check-Out Failed', msg);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 sm:p-6 bg-card border border-border/80 rounded-2xl shadow-neu">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-sans font-extrabold text-foreground tracking-tight">
              Attendance & Shift History
            </h1>
            <Badge variant={today?.isCheckedIn ? 'success' : 'neutral'}>
              {today?.isCheckedIn ? 'Checked In' : 'Checked Out'}
            </Badge>
          </div>
          <p className="text-xs sm:text-sm text-muted-foreground mt-1">
            {isManagerOrAdmin
              ? 'Manage your shift check-ins and inspect organization-wide team attendance logs.'
              : 'Log your shifts with timezone accuracy and review your personal attendance history.'}
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            void todayQuery.refetch();
            void historyQuery.refetch();
          }}
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Refresh</span>
        </Button>
      </div>

      {/* Today Overview & Live Check-In / Check-Out Panel */}
      {todayQuery.isLoading ? (
        <LoadingIndicator label="Loading today's attendance..." />
      ) : todayQuery.isError || !today ? (
        <AlertBanner
          variant="error"
          title="Unable to load today's attendance"
          message={
            todayQuery.error instanceof Error
              ? todayQuery.error.message
              : 'Failed to retrieve your attendance status.'
          }
        >
          <Button variant="outline" size="sm" onClick={() => void todayQuery.refetch()}>
            Retry
          </Button>
        </AlertBanner>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Check-In / Check-Out Controls Card */}
          <Card className="lg:col-span-2 space-y-4">
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <div>
                <CardTitle>Daily Shift Tracker</CardTitle>
                <CardDescription>
                  Local day: {today.localDate} ({today.timezone})
                </CardDescription>
              </div>
              <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                {today.isCheckedIn ? (
                  <UserCheck className="w-5 h-5" aria-hidden="true" />
                ) : (
                  <Clock className="w-5 h-5" aria-hidden="true" />
                )}
              </div>
            </CardHeader>

            <CardContent className="space-y-4">
              {actionApiError && <AlertBanner variant="error" message={actionApiError} />}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-3.5 bg-background border border-border/70 rounded-xl shadow-neu-sm">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block">
                    Current Status
                  </span>
                  <span className="text-base font-extrabold text-foreground mt-1 block">
                    {today.isCheckedIn ? 'Active Shift' : 'Off Shift'}
                  </span>
                </div>
                <div className="p-3.5 bg-background border border-border/70 rounded-xl shadow-neu-sm">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block">
                    Logged Today
                  </span>
                  <span className="text-base font-extrabold text-primary mt-1 block">
                    {formatDurationMinutes(today.totalMinutesToday)}
                  </span>
                </div>
                <div className="p-3.5 bg-background border border-border/70 rounded-xl shadow-neu-sm">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block">
                    Sessions Today
                  </span>
                  <span className="text-base font-extrabold text-foreground mt-1 block">
                    {today.sessions.length}
                  </span>
                </div>
              </div>

              <form noValidate onSubmit={(e) => void handleCheckIn(e)} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    id="attendance-timezone"
                    label="Session Timezone (IANA)"
                    value={timezone}
                    disabled={today.isCheckedIn || isMutating}
                    onChange={(e) => setTimezone(e.target.value)}
                    error={actionErrors.timezone}
                  />
                  <Input
                    id="attendance-notes"
                    label="Shift Notes (Optional)"
                    placeholder="e.g. Substation Bay 4 morning shift"
                    value={notes}
                    disabled={isMutating}
                    onChange={(e) => setNotes(e.target.value)}
                    error={actionErrors.notes}
                  />
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <Button
                    type="submit"
                    variant="primary"
                    disabled={today.isCheckedIn || isMutating}
                    isLoading={checkInMutation.isPending}
                  >
                    <LogIn className="w-4 h-4" aria-hidden="true" />
                    <span>Check In</span>
                  </Button>

                  <Button
                    type="button"
                    variant="danger"
                    disabled={!today.isCheckedIn || isMutating}
                    isLoading={checkOutMutation.isPending}
                    onClick={() => void handleCheckOut()}
                  >
                    <LogOut className="w-4 h-4" aria-hidden="true" />
                    <span>Check Out</span>
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          {/* Today's Sessions List */}
          <Card>
            <CardHeader>
              <CardTitle>Today's Sessions</CardTitle>
              <CardDescription>Server-computed shift durations</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {today.sessions.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  No check-in sessions recorded yet today.
                </p>
              ) : (
                today.sessions.map((sess) => (
                  <div
                    key={sess.id}
                    className="p-3 bg-background border border-border/70 rounded-xl shadow-neu-sm space-y-1 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-foreground">
                        In: {formatDateTime(sess.checkInAt)}
                      </span>
                      <Badge variant={sess.checkOutAt ? 'success' : 'warning'}>
                        {sess.checkOutAt
                          ? formatDurationMinutes(sess.durationMinutes ?? 0)
                          : 'Active'}
                      </Badge>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      {sess.checkOutAt
                        ? `Out: ${formatDateTime(sess.checkOutAt)}`
                        : `Open session (${sess.timezone})`}
                    </p>
                    {sess.notes && (
                      <p className="text-[11px] text-foreground truncate">{sess.notes}</p>
                    )}
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* History Filters */}
      <Card className="p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
          <Input
            id="attendance-start-date"
            label="From Date"
            type="date"
            value={startDate}
            onChange={(e) => {
              setStartDate(e.target.value);
              setPage(1);
            }}
          />

          <Input
            id="attendance-end-date"
            label="To Date"
            type="date"
            value={endDate}
            onChange={(e) => {
              setEndDate(e.target.value);
              setPage(1);
            }}
          />

          {isManagerOrAdmin && (
            <div className="space-y-1.5">
              <label
                htmlFor="attendance-user-filter"
                className="block font-sratome font-bold uppercase tracking-wider text-muted-foreground text-[11px]"
              >
                <span className="inline-flex items-center gap-1">
                  <Users className="w-3 h-3" aria-hidden="true" />
                  Filter by Member
                </span>
              </label>
              <select
                id="attendance-user-filter"
                value={selectedUserId}
                onChange={(e) => {
                  setSelectedUserId(e.target.value);
                  setPage(1);
                }}
                className="w-full bg-background border border-border rounded-xl px-3 py-2.5 text-xs text-foreground focus:outline-none focus:border-primary"
              >
                <option value="ALL">All Organization Members</option>
                {orgUsers.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.firstName} {member.lastName} ({member.role})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex items-center gap-2">
            {(startDate || endDate || selectedUserId !== 'ALL') && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setStartDate('');
                  setEndDate('');
                  setSelectedUserId('ALL');
                  setPage(1);
                }}
              >
                Clear Filters
              </Button>
            )}
          </div>
        </div>

        {dateRangeError && <FormError message={dateRangeError} />}
      </Card>

      {/* Attendance History List */}
      {historyQuery.isLoading ? (
        <LoadingIndicator label="Loading attendance history..." />
      ) : historyQuery.isError ? (
        <AlertBanner
          variant="error"
          title="Unable to load attendance history"
          message={
            historyQuery.error instanceof Error
              ? historyQuery.error.message
              : 'Failed to retrieve attendance history.'
          }
        >
          <Button variant="outline" size="sm" onClick={() => void historyQuery.refetch()}>
            Retry
          </Button>
        </AlertBanner>
      ) : historyItems.length === 0 ? (
        <Card className="p-8 text-center">
          <Calendar className="w-10 h-10 text-muted-foreground mx-auto mb-2" aria-hidden="true" />
          <p className="text-sm font-semibold text-foreground">No attendance history found</p>
          <p className="text-xs text-muted-foreground mt-1">
            No sessions match the selected date filters.
          </p>
        </Card>
      ) : (
        <>
          {/* Mobile Cards (< md) */}
          <div className="grid grid-cols-1 gap-3 md:hidden">
            {historyItems.map((row) => (
              <Card key={row.id} className="p-4 space-y-2 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    {row.user && (
                      <p className="font-bold text-foreground">
                        {row.user.firstName} {row.user.lastName}
                      </p>
                    )}
                    <p className="text-muted-foreground">
                      In: {formatDateTime(row.checkInAt)}
                    </p>
                    <p className="text-muted-foreground">
                      Out: {row.checkOutAt ? formatDateTime(row.checkOutAt) : 'Open session'}
                    </p>
                  </div>
                  <Badge variant={row.checkOutAt ? 'success' : 'warning'}>
                    {row.checkOutAt
                      ? formatDurationMinutes(row.durationMinutes ?? 0)
                      : 'Active'}
                  </Badge>
                </div>
                <div className="pt-2 border-t border-border/60 flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>{row.timezone}</span>
                  {row.notes && <span className="truncate max-w-[180px]">{row.notes}</span>}
                </div>
              </Card>
            ))}
          </div>

          {/* Desktop Table (md+) */}
          <Card className="hidden md:block p-0 overflow-hidden">
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full min-w-[720px] text-left">
                <thead className="bg-secondary/60 text-[10px] uppercase tracking-wider text-muted-foreground border-b border-border/70">
                  <tr>
                    {isManagerOrAdmin && <th className="px-5 py-3.5 font-bold">Employee</th>}
                    <th className="px-5 py-3.5 font-bold">Check In</th>
                    <th className="px-5 py-3.5 font-bold">Check Out</th>
                    <th className="px-5 py-3.5 font-bold">Duration</th>
                    <th className="px-5 py-3.5 font-bold">Timezone</th>
                    <th className="px-5 py-3.5 font-bold">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70 text-xs">
                  {historyItems.map((row) => (
                    <tr key={row.id} className="hover:bg-secondary/30 transition-colors">
                      {isManagerOrAdmin && (
                        <td className="px-5 py-3.5 font-semibold text-foreground">
                          {row.user
                            ? `${row.user.firstName} ${row.user.lastName}`
                            : 'Organization Member'}
                        </td>
                      )}
                      <td className="px-5 py-3.5 text-foreground">
                        {formatDateTime(row.checkInAt)}
                      </td>
                      <td className="px-5 py-3.5 text-muted-foreground">
                        {row.checkOutAt ? formatDateTime(row.checkOutAt) : 'Open session'}
                      </td>
                      <td className="px-5 py-3.5">
                        <Badge variant={row.checkOutAt ? 'success' : 'warning'}>
                          {row.checkOutAt
                            ? formatDurationMinutes(row.durationMinutes ?? 0)
                            : 'Active'}
                        </Badge>
                      </td>
                      <td className="px-5 py-3.5 text-muted-foreground">{row.timezone}</td>
                      <td className="px-5 py-3.5 text-muted-foreground max-w-xs truncate">
                        {row.notes ?? '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>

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
    </div>
  );
}

export default AttendancePage;
