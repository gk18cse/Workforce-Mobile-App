import type { LucideIcon } from 'lucide-react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../../components/ui/Card';

interface KpiMetricCardProps {
  label: string;
  value: string | number;
  subtitle: string;
  icon: LucideIcon;
  accent?: 'teal' | 'emerald' | 'amber' | 'rose';
}

export function KpiMetricCard({
  label,
  value,
  subtitle,
  icon: Icon,
  accent = 'teal',
}: KpiMetricCardProps) {
  const accentStyles = {
    teal: 'bg-primary/10 border-primary/20 text-primary',
    emerald: 'bg-[#2E7D5E]/10 border-[#2E7D5E]/25 text-[#2E7D5E] dark:text-[#3EB386]',
    amber: 'bg-[#C88A2E]/10 border-[#C88A2E]/25 text-[#C88A2E] dark:text-[#E0A03C]',
    rose: 'bg-[#C25B4E]/10 border-[#C25B4E]/25 text-[#C25B4E] dark:text-[#E06C5E]',
  };

  return (
    <Card className="hover:-translate-y-0.5 hover:shadow-neu-raised transition-all duration-200 group">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block truncate">
            {label}
          </span>
          <p className="text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground mt-1">
            {value}
          </p>
        </div>
        <div
          className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 shadow-neu-sm transition-colors ${accentStyles[accent]}`}
        >
          <Icon className="w-5 h-5" aria-hidden="true" />
        </div>
      </div>
      <div className="mt-3 pt-3 border-t border-border/60">
        <p className="text-[11px] font-medium text-muted-foreground truncate">{subtitle}</p>
      </div>
    </Card>
  );
}

const STATUS_DISPLAY_CONFIG: Array<{ key: string; label: string; color: string }> = [
  { key: 'COMPLETED', label: 'Completed', color: '#2E7D5E' },
  { key: 'APPROVED', label: 'Approved', color: '#438A87' },
  { key: 'IN_PROGRESS', label: 'In Progress', color: '#176B6B' },
  { key: 'IN_REVIEW', label: 'In Review', color: '#C88A2E' },
  { key: 'TODO', label: 'To Do', color: '#77736B' },
  { key: 'BLOCKED', label: 'Blocked', color: '#C25B4E' },
  { key: 'CANCELLED', label: 'Cancelled', color: '#9CA3AF' },
];

interface StatusDistributionCardProps {
  title: string;
  description: string;
  totalTasks: number;
  tasksByStatus: Record<string, number>;
}

export function StatusDistributionCard({
  title,
  description,
  totalTasks,
  tasksByStatus,
}: StatusDistributionCardProps) {
  const segments = STATUS_DISPLAY_CONFIG.map((cfg) => ({
    ...cfg,
    count: tasksByStatus[cfg.key] ?? 0,
  })).filter((s) => s.count > 0);

  const circumference = 2 * Math.PI * 36;
  const renderedSegments = segments.reduce<
    Array<{
      key: string;
      label: string;
      color: string;
      count: number;
      dash: number;
      offset: number;
    }>
  >((acc, seg) => {
    const previousTotal = acc.reduce((sum, item) => sum + item.dash, 0);
    const ratio = totalTasks > 0 ? seg.count / totalTasks : 0;
    const dash = ratio * circumference;
    acc.push({
      ...seg,
      dash,
      offset: -previousTotal,
    });
    return acc;
  }, []);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        {totalTasks === 0 ? (
          <p className="py-8 text-center text-xs text-muted-foreground">
            No tasks recorded yet for status breakdown.
          </p>
        ) : (
          <div className="flex flex-col sm:flex-row items-center gap-6">
            <div className="relative w-32 h-32 shrink-0 flex items-center justify-center">
              <svg viewBox="0 0 96 96" className="w-full h-full -rotate-90" aria-hidden="true">
                <circle
                  cx="48"
                  cy="48"
                  r="36"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="12"
                  className="text-secondary"
                />
                {renderedSegments.map((seg) => (
                  <circle
                    key={seg.key}
                    cx="48"
                    cy="48"
                    r="36"
                    fill="none"
                    stroke={seg.color}
                    strokeWidth="12"
                    strokeDasharray={`${seg.dash} ${circumference}`}
                    strokeDashoffset={seg.offset}
                  />
                ))}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-lg font-extrabold text-foreground leading-none">
                  {totalTasks}
                </span>
                <span className="text-[10px] font-semibold text-muted-foreground uppercase mt-0.5">
                  Tasks
                </span>
              </div>
            </div>

            <div className="w-full space-y-2">
              {segments.map((item) => {
                const pct = totalTasks > 0 ? Math.round((item.count / totalTasks) * 100) : 0;
                return (
                  <div key={item.key} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: item.color }}
                        />
                        <span className="text-muted-foreground font-medium truncate">
                          {item.label}
                        </span>
                      </div>
                      <span className="font-bold text-foreground shrink-0">
                        {item.count} ({pct}%)
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function PanelErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="p-4 rounded-xl bg-[#C25B4E]/10 border border-[#C25B4E]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
    >
      <div className="flex items-center gap-2 text-[#C25B4E] dark:text-[#E06C5E] font-medium">
        <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>{message}</span>
      </div>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          Retry
        </Button>
      )}
    </div>
  );
}

export function EmptySectionState({ message }: { message: string }) {
  return (
    <p className="py-6 text-center text-xs text-muted-foreground border border-dashed border-border/80 rounded-xl bg-background/50">
      {message}
    </p>
  );
}

export function SectionHeaderAction({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) {
  return (
    <Button variant="outline" size="sm" onClick={onClick} className="shrink-0">
      {label}
    </Button>
  );
}

export { Badge };
