import type { BadgeVariant } from '../../../components/ui/Badge';

export function formatDurationMinutes(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  const hrs = Math.floor(safe / 60);
  const mins = safe % 60;
  if (hrs === 0) return `${mins}m`;
  if (mins === 0) return `${hrs}h`;
  return `${hrs}h ${mins}m`;
}

export function formatShortDate(isoString: string | null | undefined): string {
  if (!isoString) return 'No date';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return 'Invalid date';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function formatDateTime(isoString: string | null | undefined): string {
  if (!isoString) return '—';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function getStatusBadgeVariant(status: string): BadgeVariant {
  switch (status) {
    case 'COMPLETED':
    case 'APPROVED':
    case 'RESOLVED':
    case 'ACTIVE':
      return 'success';
    case 'IN_PROGRESS':
    case 'PLANNED':
      return 'brand';
    case 'IN_REVIEW':
    case 'PENDING':
    case 'ON_HOLD':
      return 'warning';
    case 'BLOCKED':
    case 'REJECTED':
    case 'OPEN':
    case 'URGENT':
    case 'CRITICAL':
      return 'danger';
    case 'HIGH':
      return 'amber';
    default:
      return 'neutral';
  }
}
