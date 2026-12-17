import { motion } from 'framer-motion';
import { ArrowRight, Loader2, Lock, Mail } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AlertBanner } from '../../../components/ui/FormError';
import { Input } from '../../../components/ui/Input';
import { ApiError } from '../../../lib/apiClient';
import { extractFieldErrors, loginFormSchema } from '../authSchemas';
import { AuthLayout } from '../components/AuthLayout';
import { useAuth } from '../useAuth';

interface LocationState {
  from?: { pathname?: string };
}

export function LoginPage() {
  const { signIn, sessionNotice, clearSessionNotice } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTarget = (location.state as LocationState | null)?.from?.pathname || '/';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [apiError, setApiError] = useState<ApiError | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) {
      return;
    }

    setApiError(null);
    clearSessionNotice();

    const parsed = loginFormSchema.safeParse({ email, password });
    if (!parsed.success) {
      setFieldErrors(extractFieldErrors(parsed.error));
      return;
    }

    setFieldErrors({});
    submittingRef.current = true;
    setIsSubmitting(true);

    try {
      await signIn(parsed.data);
      navigate(redirectTarget, { replace: true });
    } catch (error) {
      setApiError(
        error instanceof ApiError
          ? error
          : new ApiError('Sign in failed. Please try again.', 500)
      );
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <AuthLayout
      viewKey="login-view"
      title="Welcome Back"
      subtitle="Enter your operational credentials to access your dashboard."
      footer={
        <div className="space-y-2">
          <p>
            Need a workspace for your organization?{' '}
            <Link
              to="/register-org"
              className="font-sratome text-xs font-bold uppercase tracking-wider text-foreground hover:text-primary hover:underline ml-1"
            >
              Create Organization
            </Link>
          </p>
          <p>
            Received an admin invitation?{' '}
            <Link
              to="/accept-invite"
              className="font-sratome text-xs font-bold uppercase tracking-wider text-foreground hover:text-primary hover:underline ml-1"
            >
              Accept Invite
            </Link>
          </p>
        </div>
      }
    >
      {sessionNotice && (
        <AlertBanner variant="warning" title="Session ended" message={sessionNotice} />
      )}

      {apiError && (
        <AlertBanner
          variant="error"
          title={apiError.isNetworkError ? 'Connection error' : 'Authentication failed'}
          message={apiError.message}
          fieldErrors={apiError.fieldErrors}
        />
      )}

      <form noValidate onSubmit={handleSubmit} className="space-y-4">
        <Input
          id="login-email"
          label="Work Email"
          type="email"
          autoComplete="email"
          placeholder="name@organization.com"
          leftIcon={<Mail className="w-4 h-4" aria-hidden="true" />}
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            if (fieldErrors.email) {
              setFieldErrors((prev) => ({ ...prev, email: '' }));
            }
          }}
          error={fieldErrors.email}
          disabled={isSubmitting}
          required
        />

        <Input
          id="login-password"
          label="Password"
          type="password"
          autoComplete="current-password"
          placeholder="••••••••••••"
          leftIcon={<Lock className="w-4 h-4" aria-hidden="true" />}
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            if (fieldErrors.password) {
              setFieldErrors((prev) => ({ ...prev, password: '' }));
            }
          }}
          error={fieldErrors.password}
          disabled={isSubmitting}
          required
        />

        <div className="flex items-center justify-end pt-1">
          <Link
            to="/forgot-password"
            className="font-sratome text-[10px] uppercase font-bold tracking-wider text-muted-foreground hover:text-foreground transition-colors"
          >
            Forgot Password?
          </Link>
        </div>

        <div className="pt-2">
          <motion.button
            type="submit"
            disabled={isSubmitting}
            whileHover={{ scale: 1.01 }}
            whileTap={{ scale: 0.98 }}
            className="w-full bg-primary text-primary-foreground font-sratome text-xs font-bold uppercase tracking-wider py-3 rounded-xl border border-border shadow-md hover:bg-primary/95 flex items-center justify-center space-x-2 transition-all disabled:opacity-60 cursor-pointer"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                <span>Authenticating...</span>
              </>
            ) : (
              <>
                <span>Sign In to Platform</span>
                <ArrowRight className="w-3.5 h-3.5 ml-1" aria-hidden="true" />
              </>
            )}
          </motion.button>
        </div>
      </form>
    </AuthLayout>
  );
}
