import { motion } from 'framer-motion';
import { ArrowLeft, ArrowRight, Loader2, Mail } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { AlertBanner } from '../../../components/ui/FormError';
import { Input } from '../../../components/ui/Input';
import { ApiError } from '../../../lib/apiClient';
import { authApi } from '../authApi';
import { extractFieldErrors, forgotPasswordFormSchema } from '../authSchemas';
import { AuthLayout } from '../components/AuthLayout';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [apiError, setApiError] = useState<ApiError | null>(null);
  const [serverMessage, setServerMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) {
      return;
    }

    setApiError(null);
    setServerMessage(null);

    const parsed = forgotPasswordFormSchema.safeParse({ email });
    if (!parsed.success) {
      setFieldErrors(extractFieldErrors(parsed.error));
      return;
    }

    setFieldErrors({});
    submittingRef.current = true;
    setIsSubmitting(true);

    try {
      const response = await authApi.forgotPassword(parsed.data);
      setServerMessage(response.message);
    } catch (error) {
      setApiError(
        error instanceof ApiError
          ? error
          : new ApiError('Unable to submit password reset request.', 500)
      );
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <AuthLayout
      viewKey="forgot-password-view"
      topAction={
        <Link
          to="/login"
          className="inline-flex items-center gap-1 font-sratome text-[10px] uppercase font-bold tracking-wider text-muted-foreground hover:text-foreground mb-1"
        >
          <ArrowLeft className="w-3 h-3" aria-hidden="true" /> Back to Sign In
        </Link>
      }
      title="Forgot Password"
      subtitle="Request a single-use cryptographic password reset token."
      footer={
        <div className="space-y-2">
          <p>
            Already have a reset token?{' '}
            <Link
              to="/reset-password"
              className="font-sratome text-xs font-bold uppercase tracking-wider text-foreground hover:text-primary hover:underline ml-1"
            >
              Enter Reset Token
            </Link>
          </p>
        </div>
      }
    >
      {apiError && (
        <AlertBanner
          variant="error"
          title={apiError.isNetworkError ? 'Connection error' : 'Request failed'}
          message={apiError.message}
          fieldErrors={apiError.fieldErrors}
        />
      )}

      {serverMessage && (
        <AlertBanner variant="info" title="Reset request recorded" message={serverMessage}>
          <p className="text-[11px] text-muted-foreground">
            Outbound email delivery (SMTP/Resend/SES) must be configured in the backend deployment
            environment before reset emails are sent externally. Once you have your token, continue
            on the{' '}
            <Link to="/reset-password" className="font-semibold text-primary underline">
              Reset Password page
            </Link>
            .
          </p>
        </AlertBanner>
      )}

      <form noValidate onSubmit={handleSubmit} className="space-y-4">
        <Input
          id="forgot-email"
          label="Account Email"
          type="email"
          autoComplete="email"
          placeholder="name@organization.com"
          leftIcon={<Mail className="w-4 h-4" aria-hidden="true" />}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={fieldErrors.email}
          disabled={isSubmitting}
          required
        />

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
              <span>Submitting Request...</span>
            </>
          ) : (
            <>
              <span>Request Reset Token</span>
              <ArrowRight className="w-3.5 h-3.5 ml-1" aria-hidden="true" />
            </>
          )}
        </motion.button>
      </form>
    </AuthLayout>
  );
}
