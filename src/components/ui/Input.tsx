import { Eye, EyeOff } from 'lucide-react';
import { useState, type InputHTMLAttributes, type ReactNode } from 'react';

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
  id: string;
  label: string;
  error?: string;
  helperText?: string;
  leftIcon?: ReactNode;
  compactLabel?: boolean;
}

export function Input({
  id,
  label,
  error,
  helperText,
  leftIcon,
  compactLabel = false,
  type = 'text',
  className = '',
  required,
  ...inputProps
}: InputProps) {
  const [showPassword, setShowPassword] = useState(false);
  const isPasswordField = type === 'password';
  const resolvedType = isPasswordField && showPassword ? 'text' : type;
  const errorId = error ? `${id}-error` : undefined;
  const helperId = helperText && !error ? `${id}-helper` : undefined;
  const describedBy = [errorId, helperId].filter(Boolean).join(' ') || undefined;

  return (
    <div className="space-y-1.5">
      <label
        htmlFor={id}
        className={`block font-sratome font-bold uppercase tracking-wider text-muted-foreground ${
          compactLabel ? 'text-[10px]' : 'text-[11px]'
        }`}
      >
        {label}
        {required && (
          <span className="ml-0.5 text-rose-500" aria-hidden="true">
            *
          </span>
        )}
      </label>

      <div className="relative">
        {leftIcon && (
          <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-muted-foreground">
            {leftIcon}
          </div>
        )}

        <input
          id={id}
          type={resolvedType}
          required={required}
          aria-invalid={Boolean(error)}
          aria-describedby={describedBy}
          className={`w-full bg-background border ${
            error ? 'border-rose-500 focus:border-rose-500' : 'border-border focus:border-primary'
          } rounded-xl ${leftIcon ? 'pl-10' : 'px-3.5'} ${
            isPasswordField ? 'pr-11' : leftIcon ? 'pr-4' : ''
          } py-2.5 font-sans text-xs text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-1 focus:ring-primary/20 transition-all disabled:opacity-50 disabled:cursor-not-allowed ${className}`}
          {...inputProps}
        />

        {isPasswordField && (
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-muted-foreground hover:text-foreground transition-colors focus:outline-none"
            aria-label={showPassword ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
          >
            {showPassword ? (
              <EyeOff className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Eye className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        )}
      </div>

      {error ? (
        <p id={errorId} role="alert" className="text-[11px] text-rose-500 font-sans mt-1">
          {error}
        </p>
      ) : helperText ? (
        <p id={helperId} className="text-[11px] text-muted-foreground font-sans mt-1">
          {helperText}
        </p>
      ) : null}
    </div>
  );
}
