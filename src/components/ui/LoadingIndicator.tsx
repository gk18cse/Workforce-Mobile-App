interface LoadingIndicatorProps {
  label?: string;
  fullScreen?: boolean;
  className?: string;
}

export function LoadingIndicator({
  label = 'Loading...',
  fullScreen = false,
  className = '',
}: LoadingIndicatorProps) {
  const containerClass = fullScreen
    ? 'min-h-screen bg-background text-muted-foreground flex items-center justify-center px-4'
    : 'flex items-center justify-center py-6';

  return (
    <div className={`${containerClass} ${className}`} role="status" aria-live="polite">
      <div className="flex items-center space-x-3">
        <div
          className="w-5 h-5 border-2 border-primary border-t-transparent rounded-full animate-spin"
          aria-hidden="true"
        />
        <span className="font-sratome text-xs uppercase tracking-wider text-muted-foreground font-semibold">
          {label}
        </span>
      </div>
    </div>
  );
}
