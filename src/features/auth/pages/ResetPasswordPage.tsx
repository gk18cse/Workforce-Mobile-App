import { motion } from 'framer-motion';
import { ArrowLeft, ArrowRight, KeyRound, Loader2 } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertBanner } from '../../../components/ui/FormError';
import { Input } from '../../../components/ui/Input';
import { ApiError } from '../../../lib/apiClient';
import { authApi } from '../authApi';
import { extractFieldErrors, resetPasswordFormSchema } from '../authSchemas';
import { AuthLayout } from '../components/AuthLayout';
import { PasswordRequirements } from '../components/PasswordRequirements';

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const [token, setToken] = useState(() => searchParams.get('token') ?? '');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [apiError, setApiError] = useState<ApiError | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) {
      return;
    }

    setApiError(null);
    setSuccessMessage(null);

    const parsed = resetPasswordFormSchema.safeParse({
      token,
      newPassword,
      confirmPassword,
    });

    if (!parsed.success) {
      setFieldErrors(extractFieldErrors(parsed.error));
      return;
    }

    setFieldErrors({});
    submittingRef.current = true;
    setIsSubmitting(true);

    try {
      const response = await authApi.resetPassword({
        token: parsed.data.token,
        newPassword: parsed.data.newPassword,
      });
      setSuccessMessage(response.message);
      setNewPassword('');
      setConfirmPassword('');
    } catch (error) {
      setApiError(
        error instanceof ApiError
          ? error
          : new ApiError('Unable to reset password. Please try again.', 500)
      );
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <AuthLayout
      viewKey="reset-password-view"
      topAction={
        <Link
          to="/login"
          className="inline-flex items-center gap-1 font-sratome text-[10px] uppercase font-bold tracking-wider text-muted-foreground hover:text-foreground mb-1"
        >
          <ArrowLeft className="w-3 h-3" aria-hidden="true" /> Back to Sign In
        </Link>
      }
      title="Reset Password"
      subtitle="Consume your single-use reset token and invalidate all prior active sessions."
      footer={
        <p>
          Return to{' '}
          <Link
            to="/login"
            className="font-sratome text-xs font-bold uppercase tracking-wider text-foreground hover:text-primary hover:underline ml-1"
          >
            Sign In Instead
          </Link>
        </p>
      }
    >
      {apiError && (
        <AlertBanner
          variant="error"
          title={apiError.isNetworkError ? 'Connection error' : 'Password reset failed'}
          message={apiError.message}
          fieldErrors={apiError.fieldErrors}
        />
      )}

      {successMessage && (
        <AlertBanner variant="success" title="Password updated" message={successMessage}>
          <Link to="/login" className="inline-block font-semibold text-primary underline">
            Sign in with your new password
          </Link>
        </AlertBanner>
      )}

      <form noValidate onSubmit={handleSubmit} className="space-y-3.5">
        <Input
          id="reset-token"
          label="Reset Token"
          compactLabel
          leftIcon={<KeyRound className="w-4 h-4" aria-hidden="true" />}
          placeholder="Paste your password reset token"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          error={fieldErrors.token}
          disabled={isSubmitting || Boolean(successMessage)}
          required
        />

        <Input
          id="reset-new-password"
          label="New Password"
          compactLabel
          type="password"
          autoComplete="new-password"
          placeholder="••••••••••••"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          error={fieldErrors.newPassword}
          disabled={isSubmitting || Boolean(successMessage)}
          required
        />

        <PasswordRequirements password={newPassword} />

        <Input
          id="reset-confirm-password"
          label="Confirm New Password"
          compactLabel
          type="password"
          autoComplete="new-password"
          placeholder="••••••••••••"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          error={fieldErrors.confirmPassword}
          disabled={isSubmitting || Boolean(successMessage)}
          required
        />

        <div className="pt-2">
          <motion.button
            type="submit"
            disabled={isSubmitting || Boolean(successMessage)}
            whileHover={{ scale: 1.01 }}
            whileTap={{ scale: 0.98 }}
            className="w-full bg-primary text-primary-foreground font-sratome text-xs font-bold uppercase tracking-wider py-3 rounded-xl border border-border shadow-md hover:bg-primary/95 flex items-center justify-center space-x-2 transition-all disabled:opacity-60 cursor-pointer"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                <span>Resetting Password...</span>
              </>
            ) : (
              <>
                <span>Reset Password</span>
                <ArrowRight className="w-3.5 h-3.5 ml-1" aria-hidden="true" />
              </>
            )}
          </motion.button>
        </div>
      </form>
    </AuthLayout>
  );
}
