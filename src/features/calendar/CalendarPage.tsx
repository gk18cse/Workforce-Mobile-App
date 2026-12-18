import {
  ArrowUpRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  List,
  Search,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Badge, type BadgeVariant } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { AlertBanner, FormError } from '../../components/ui/FormError';
import { LoadingIndicator } from '../../components/ui/LoadingIndicator';
import { Modal } from '../../components/ui/Modal';
import { ApiError } from '../../lib/apiClient';
import type { UserRole } from '../../types/auth';
import type { CalendarEventItem } from '../../types/workforce';
import { useAuth } from '../auth/useAuth';
import { formatDateTime, getStatusBadgeVariant } from '../dashboard/utils/formatters';
import {
  MAX_CALENDAR_RANGE_DAYS,
  calendarDateRangeSchema,
  toUtcRangeIso,
} from './calendarSchemas';
import { useCalendarEvents } from './useCalendar';

type ViewMode = 'MONTH' | 'AGENDA';
type EventTypeFilter = 'ALL' | 'Task' | 'Project' | 'Approval';

function formatYmdUtc(year: number, monthIndex: number, day: number): string {
  const m = String(monthIndex + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${year}-${m}-${d}`;
}

function getMonthBoundsYmd(year: number, monthIndex: number): { startYmd: string; endYmd: string } {
  const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  return {
    startYmd: formatYmdUtc(year, monthIndex, 1),
    endYmd: formatYmdUtc(year, monthIndex, lastDay),
  };
}

function toEventUtcYmd(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  return formatYmdUtc(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

function getEntityBadgeVariant(entityType: CalendarEventItem['entityType']): BadgeVariant {
  switch (entityType) {
    case 'Task':
      return 'brand';
    case 'Project':
      return 'success';
    case 'Approval':
      return 'warning';
    default:
      return 'neutral';
  }
}

function getEventDestination(
  event: CalendarEventItem,
  role?: UserRole
): { path: string; label: string } {
  if (event.entityType === 'Project') {
    return { path: '/projects', label: 'Open Projects' };
  }
  if (event.entityType === 'Approval' && (role === 'ADMIN' || role === 'MANAGER')) {
    return { path: '/approvals', label: 'Open Approval Queue' };
  }
  return { path: '/tasks', label: 'Open Tasks' };
}

export function CalendarPage() {
  const navigate = useNavigate();
  const { user } = useAuth();

  const [todayYmd] = useState(() => {
    const d = new Date();
    return formatYmdUtc(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  });
  const [cursorYear, setCursorYear] = useState(() => new Date().getUTCFullYear());
  const [cursorMonth, setCursorMonth] = useState(() => new Date().getUTCMonth());

  const [startDateInput, setStartDateInput] = useState(() => {
    const d = new Date();
    return getMonthBoundsYmd(d.getUTCFullYear(), d.getUTCMonth()).startYmd;
  });
  const [endDateInput, setEndDateInput] = useState(() => {
    const d = new Date();
    return getMonthBoundsYmd(d.getUTCFullYear(), d.getUTCMonth()).endYmd;
  });

  const [viewMode, setViewMode] = useState<ViewMode>('MONTH');
  const [typeFilter, setTypeFilter] = useState<EventTypeFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedEvent, setSelectedEvent] = useState<CalendarEventItem | null>(null);

  const rangeValidation = useMemo(
    () =>
      calendarDateRangeSchema.safeParse({
        startDate: startDateInput,
        endDate: endDateInput,
      }),
    [startDateInput, endDateInput]
  );

  const rangeError = rangeValidation.success
    ? null
    : rangeValidation.error.issues[0]?.message ?? 'Invalid date range';

  const apiRangeParams = useMemo(() => {
    if (!rangeValidation.success) return {};
    return toUtcRangeIso(startDateInput, endDateInput) ?? {};
  }, [rangeValidation.success, startDateInput, endDateInput]);

  const calendarQuery = useCalendarEvents(apiRangeParams, {
    enabled: rangeValidation.success,
  });

  const events = useMemo(
    () => calendarQuery.data?.events ?? [],
    [calendarQuery.data?.events]
  );

  const visibleEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return events.filter((event) => {
      if (typeFilter !== 'ALL' && event.entityType !== typeFilter) {
        return false;
      }
      if (!q) return true;
      return (
        event.title.toLowerCase().includes(q) ||
        event.entityType.toLowerCase().includes(q) ||
        event.status.toLowerCase().includes(q)
      );
    });
  }, [events, typeFilter, searchQuery]);

  const eventsByDay = useMemo(() => {
    const map = new Map<string, CalendarEventItem[]>();
    for (const ev of visibleEvents) {
      const ymd = toEventUtcYmd(ev.date);
      if (!ymd) continue;
      const list = map.get(ymd) ?? [];
      list.push(ev);
      map.set(ymd, list);
    }
    return map;
  }, [visibleEvents]);

  const jumpToMonth = (year: number, monthIndex: number) => {
    const normalized = new Date(Date.UTC(year, monthIndex, 1));
    const y = normalized.getUTCFullYear();
    const m = normalized.getUTCMonth();
    const bounds = getMonthBoundsYmd(y, m);
    setCursorYear(y);
    setCursorMonth(m);
    setStartDateInput(bounds.startYmd);
    setEndDateInput(bounds.endYmd);
  };

  const activeMonthLabel = useMemo(() => {
    const d = new Date(Date.UTC(cursorYear, cursorMonth, 1));
    return d.toLocaleDateString(undefined, {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
  }, [cursorYear, cursorMonth]);

  const monthCells = useMemo(() => {
    const firstWeekday = new Date(Date.UTC(cursorYear, cursorMonth, 1)).getUTCDay();
    const daysInMonth = new Date(Date.UTC(cursorYear, cursorMonth + 1, 0)).getUTCDate();
    const cells: Array<{ day: number | null; ymd: string | null }> = [];
    for (let i = 0; i < firstWeekday; i += 1) {
      cells.push({ day: null, ymd: null });
    }
    for (let d = 1; d <= daysInMonth; d += 1) {
      cells.push({ day: d, ymd: formatYmdUtc(cursorYear, cursorMonth, d) });
    }
    while (cells.length % 7 !== 0) {
      cells.push({ day: null, ymd: null });
    }
    return cells;
  }, [cursorYear, cursorMonth]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl font-bold text-foreground">
            Milestones &amp; Calendar
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Task deadlines, project milestones, and pending approval timelines (max{' '}
            {MAX_CALENDAR_RANGE_DAYS}-day window).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-secondary/70 p-1">
            <button
              type="button"
              onClick={() => setViewMode('MONTH')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                viewMode === 'MONTH'
                  ? 'bg-card text-foreground shadow-neu-sm'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <CalendarDays className="w-3.5 h-3.5" aria-hidden="true" />
              Month
            </button>
            <button
              type="button"
              onClick={() => setViewMode('AGENDA')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                viewMode === 'AGENDA'
                  ? 'bg-card text-foreground shadow-neu-sm'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <List className="w-3.5 h-3.5" aria-hidden="true" />
              Agenda
            </button>
          </div>
        </div>
      </div>

      {/* Navigation, Range & Filters */}
      <Card className="space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Month Navigation */}
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label="Previous month"
              onClick={() => jumpToMonth(cursorYear, cursorMonth - 1)}
            >
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              Previous
            </Button>
            <span className="px-2 text-sm font-bold text-foreground min-w-[140px] text-center">
              {activeMonthLabel}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label="Next month"
              onClick={() => jumpToMonth(cursorYear, cursorMonth + 1)}
            >
              Next
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                const now = new Date();
                jumpToMonth(now.getUTCFullYear(), now.getUTCMonth());
              }}
            >
              Today
            </Button>
          </div>

          {/* Custom Date Range (<= 90 days) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label
                htmlFor="calendar-start-date"
                className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1"
              >
                Start Date
              </label>
              <input
                id="calendar-start-date"
                type="date"
                value={startDateInput}
                onChange={(e) => setStartDateInput(e.target.value)}
                className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </div>
            <div>
              <label
                htmlFor="calendar-end-date"
                className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1"
              >
                End Date
              </label>
              <input
                id="calendar-end-date"
                type="date"
                value={endDateInput}
                onChange={(e) => setEndDateInput(e.target.value)}
                className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </div>
          </div>
        </div>

        <FormError message={rangeError ?? undefined} />

        {/* Type Filter + Search */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-border/60">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Event type filter">
            {(['ALL', 'Task', 'Project', 'Approval'] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setTypeFilter(option)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                  typeFilter === option
                    ? 'bg-primary text-white shadow-neu-sm'
                    : 'bg-secondary/60 text-muted-foreground hover:text-foreground'
                }`}
              >
                {option === 'ALL' ? 'All Events' : `${option}s`}
              </button>
            ))}
          </div>

          <div className="relative sm:w-64">
            <Search
              className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="Filter loaded events"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter events by title..."
              className="w-full rounded-xl border border-border bg-background pl-9 pr-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
            />
          </div>
        </div>
      </Card>

      {/* Role Scoping Notice */}
      {user?.role === 'EMPLOYEE' && (
        <AlertBanner
          variant="info"
          message="Showing your assigned or created tasks, organization project milestones, and your pending approval requests within the selected date window."
        />
      )}

      {/* Calendar Body */}
      {!rangeValidation.success ? (
        <Card className="py-10 text-center">
          <p className="text-sm font-semibold text-foreground">
            Invalid calendar date window
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            Adjust the date range to {MAX_CALENDAR_RANGE_DAYS} days or fewer to load events.
          </p>
        </Card>
      ) : calendarQuery.isLoading ? (
        <Card>
          <LoadingIndicator label="Loading calendar events..." />
        </Card>
      ) : calendarQuery.isError ? (
        <Card className="space-y-4">
          <AlertBanner
            message={
              calendarQuery.error instanceof ApiError
                ? calendarQuery.error.message
                : 'Unable to load calendar events.'
            }
            variant="error"
          />
          <div>
            <Button variant="outline" size="sm" onClick={() => void calendarQuery.refetch()}>
              Retry
            </Button>
          </div>
        </Card>
      ) : viewMode === 'MONTH' ? (
        <Card className="space-y-4">
          {/* Desktop & Tablet Month Grid */}
          <div className="hidden md:grid grid-cols-7 gap-2">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((weekday) => (
              <div
                key={weekday}
                className="text-center text-[11px] font-bold uppercase tracking-wider text-muted-foreground py-1"
              >
                {weekday}
              </div>
            ))}

            {monthCells.map((cell, index) => {
              if (!cell.day || !cell.ymd) {
                return (
                  <div
                    key={`empty-${index}`}
                    className="min-h-[104px] rounded-xl bg-secondary/25 border border-border/30"
                  />
                );
              }
              const dayEvents = eventsByDay.get(cell.ymd) ?? [];
              const isToday = cell.ymd === todayYmd;

              return (
                <div
                  key={cell.ymd}
                  className={`min-h-[104px] rounded-xl border p-2 flex flex-col gap-1.5 ${
                    isToday
                      ? 'border-primary bg-primary/[0.06]'
                      : 'border-border/60 bg-background/60'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`text-xs font-bold ${
                        isToday ? 'text-primary' : 'text-foreground'
                      }`}
                    >
                      {cell.day}
                    </span>
                    {dayEvents.length > 0 && (
                      <span className="text-[10px] font-semibold text-muted-foreground">
                        {dayEvents.length}
                      </span>
                    )}
                  </div>

                  <div className="space-y-1 overflow-y-auto max-h-20">
                    {dayEvents.slice(0, 3).map((ev) => (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={() => setSelectedEvent(ev)}
                        className="w-full text-left px-1.5 py-1 rounded-lg bg-card border border-border/60 hover:border-primary/60 text-[11px] font-medium text-foreground truncate cursor-pointer transition-colors"
                      >
                        <span className="font-bold text-primary mr-1">
                          {ev.entityType.slice(0, 1)}:
                        </span>
                        {ev.title}
                      </button>
                    ))}
                    {dayEvents.length > 3 && (
                      <button
                        type="button"
                        onClick={() => setViewMode('AGENDA')}
                        className="text-[10px] font-semibold text-primary hover:underline cursor-pointer"
                      >
                        +{dayEvents.length - 3} more
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Mobile Compact List inside Month View */}
          <div className="md:hidden space-y-2.5">
            {visibleEvents.length === 0 ? (
              <p className="text-center text-sm text-muted-foreground py-8">
                No milestones or deadlines in this window.
              </p>
            ) : (
              visibleEvents.map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => setSelectedEvent(ev)}
                  className="w-full text-left p-3 rounded-xl bg-background/80 border border-border/70 space-y-1.5 cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Badge variant={getEntityBadgeVariant(ev.entityType)}>
                      {ev.entityType}
                    </Badge>
                    <span className="text-[11px] text-muted-foreground">
                      {formatDateTime(ev.date)}
                    </span>
                  </div>
                  <p className="text-sm font-bold text-foreground break-words">{ev.title}</p>
                  <div className="flex flex-wrap gap-1.5">
                    <Badge variant={getStatusBadgeVariant(ev.status)}>{ev.status}</Badge>
                    {ev.priority && (
                      <Badge variant={getStatusBadgeVariant(ev.priority)}>{ev.priority}</Badge>
                    )}
                  </div>
                </button>
              ))
            )}
          </div>

          {visibleEvents.length === 0 && (
            <div className="hidden md:block text-center py-4 text-xs text-muted-foreground">
              No scheduled tasks, project deadlines, or pending approvals in this range.
            </div>
          )}
        </Card>
      ) : visibleEvents.length === 0 ? (
        <Card className="py-12 text-center space-y-2">
          <div className="w-12 h-12 rounded-2xl bg-secondary/70 text-primary mx-auto flex items-center justify-center">
            <CalendarDays className="w-6 h-6" aria-hidden="true" />
          </div>
          <h2 className="text-base font-bold text-foreground">No events found</h2>
          <p className="text-sm text-muted-foreground max-w-md mx-auto">
            No matching tasks, project milestones, or approvals appear within this date range.
          </p>
        </Card>
      ) : (
        <div className="space-y-3">
          {visibleEvents.map((ev) => (
            <Card key={ev.id}>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={getEntityBadgeVariant(ev.entityType)}>
                      {ev.entityType}
                    </Badge>
                    <h2 className="text-sm font-bold text-foreground break-words">{ev.title}</h2>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span>{formatDateTime(ev.date)}</span>
                    <Badge variant={getStatusBadgeVariant(ev.status)}>{ev.status}</Badge>
                    {ev.priority && (
                      <Badge variant={getStatusBadgeVariant(ev.priority)}>{ev.priority}</Badge>
                    )}
                  </div>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setSelectedEvent(ev)}
                >
                  Inspect Event
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Event Detail Modal */}
      <Modal
        isOpen={Boolean(selectedEvent)}
        onClose={() => setSelectedEvent(null)}
        title="Calendar Event Detail"
        subtitle={selectedEvent ? `${selectedEvent.entityType} Milestone` : undefined}
        maxWidthClassName="max-w-md"
      >
        {selectedEvent && (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={getEntityBadgeVariant(selectedEvent.entityType)}>
                {selectedEvent.entityType}
              </Badge>
              <Badge variant={getStatusBadgeVariant(selectedEvent.status)}>
                {selectedEvent.status}
              </Badge>
              {selectedEvent.priority && (
                <Badge variant={getStatusBadgeVariant(selectedEvent.priority)}>
                  {selectedEvent.priority}
                </Badge>
              )}
            </div>

            <div className="p-3.5 rounded-xl bg-secondary/40 border border-border/60 space-y-1">
              <p className="font-bold text-foreground">{selectedEvent.title}</p>
              <p className="text-xs text-muted-foreground">
                Scheduled: {formatDateTime(selectedEvent.date)}
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-border/60">
              <Button type="button" variant="ghost" onClick={() => setSelectedEvent(null)}>
                Close
              </Button>
              <Button
                type="button"
                variant="primary"
                onClick={() => {
                  const dest = getEventDestination(selectedEvent, user?.role);
                  setSelectedEvent(null);
                  navigate(dest.path);
                }}
              >
                {getEventDestination(selectedEvent, user?.role).label}
                <ArrowUpRight className="w-4 h-4 ml-1" aria-hidden="true" />
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
