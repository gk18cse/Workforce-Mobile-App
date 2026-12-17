import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ApiFieldError } from '../../types/auth';

export interface FormErrorProps {
  id?: string;
  message?: string | null;
  className?: string;
}

export function FormError({ id, message, className = '' }: FormErrorProps) {
  if (!message) {
    return null;
  }

  return (
    <p id={id} role="alert" className={`text-[11px] text-rose-500 font-sans mt-1 ${className}`}>
      {message}
    </p>
  );
}

export interface AlertBannerProps {
  variant: 'error' | 'success' | 'info' | 'warning';
  title?: string;
  message: string;
  fieldErrors?: ApiFieldError[];
  children?: ReactNode;
}

const VARIANT_CLASSES: Record<AlertBannerProps['variant'], string> = {
  error: 'bg-secondary/80 border border-rose-500/30 text-rose-600 dark:text-rose-400',
  success: 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 dark:text-emerald-400',
  info: 'bg-primary/10 border border-primary/25 text-foreground',
  warning: 'bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-300',
};

export function AlertBanner({
  variant,
  title,
  message,
  fieldErrors,
  children,
}: AlertBannerProps) {
  const role = variant === 'error' || variant === 'warning' ? 'alert' : 'status';

  const icon =
    variant === 'error' ? (
      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
    ) : variant === 'success' ? (
      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
    ) : variant === 'warning' ? (
      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
    ) : (
      <Info className="w-4 h-4 shrink-0 mt-0.5 text-primary" aria-hidden="true" />
    );

  return (
    <div
      role={role}
      className={`p-3 rounded-xl flex items-start gap-2.5 text-xs font-sans leading-relaxed ${VARIANT_CLASSES[variant]}`}
    >
      {icon}
      <div className="min-w-0 flex-1 space-y-1">
        {title && <p className="font-bold">{title}</p>}
        <p>{message}</p>
        {fieldErrors && fieldErrors.length > 0 && (
          <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-[11px]">
            {fieldErrors.map((err, idx) => (
              <li key={`${err.path}-${idx}`}>
                <span className="font-semibold">{err.path}:</span> {err.message}
              </li>
            ))}
          </ul>
        )}
        {children && <div className="mt-1.5">{children}</div>}
      </div>
    </div>
  );
}
