import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ToastContext, type ToastContextType, type ToastType } from './toastContext';

interface ToastMessage {
  id: string;
  type: ToastType;
  title: string;
  description?: string;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const removeToast = useCallback((id: string) => {
    const existingTimer = timersRef.current.get(id);
    if (existingTimer) {
      clearTimeout(existingTimer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timer of timers.values()) {
        clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  const showToast = useCallback(
    (title: string, description?: string, type: ToastType = 'info') => {
      const id = Math.random().toString(36).substring(2, 9);
      setToasts((prev) => [...prev, { id, title, description, type }]);

      const timer = setTimeout(() => {
        removeToast(id);
      }, 4500);
      timersRef.current.set(id, timer);
    },
    [removeToast]
  );

  const showSuccess = useCallback(
    (title: string, description?: string) => {
      showToast(title, description, 'success');
    },
    [showToast]
  );

  const showError = useCallback(
    (title: string, description?: string) => {
      showToast(title, description, 'error');
    },
    [showToast]
  );

  const contextValue = useMemo<ToastContextType>(
    () => ({ showToast, showSuccess, showError }),
    [showToast, showSuccess, showError]
  );

  return (
    <ToastContext.Provider value={contextValue}>
      {children}
      {/* Floating Toast Notification Container */}
      <div className="fixed bottom-5 right-5 z-50 flex flex-col space-y-3 max-w-md w-full px-4 sm:px-0 pointer-events-none">
        {toasts.map((toast) => {
          const icons = {
            success: <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" aria-hidden="true" />,
            error: <XCircle className="w-5 h-5 text-rose-400 shrink-0" aria-hidden="true" />,
            warning: <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" aria-hidden="true" />,
            info: <Info className="w-5 h-5 text-[#2DA19E] shrink-0" aria-hidden="true" />,
          };

          const borders = {
            success: 'border-emerald-500/40 bg-slate-900/95',
            error: 'border-rose-500/40 bg-slate-900/95',
            warning: 'border-amber-500/40 bg-slate-900/95',
            info: 'border-[#2DA19E]/40 bg-slate-900/95',
          };

          return (
            <div
              key={toast.id}
              role={toast.type === 'error' || toast.type === 'warning' ? 'alert' : 'status'}
              className={`pointer-events-auto flex items-start justify-between p-4 rounded-xl border shadow-2xl backdrop-blur-xl ${borders[toast.type]}`}
            >
              <div className="flex items-start space-x-3">
                {icons[toast.type]}
                <div>
                  <h4 className="text-sm font-bold text-slate-100">{toast.title}</h4>
                  {toast.description && (
                    <p className="text-xs text-slate-300 mt-0.5">{toast.description}</p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => removeToast(toast.id)}
                aria-label="Dismiss notification"
                className="text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}
