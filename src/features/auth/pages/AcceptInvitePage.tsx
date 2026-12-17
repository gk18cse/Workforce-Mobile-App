import { motion } from 'framer-motion';
import { ArrowRight, KeyRound, Loader2 } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertBanner } from '../../../components/ui/FormError';
import { Input } from '../../../components/ui/Input';
import { ApiError } from '../../../lib/apiClient';
import {
  acceptInviteFormSchema,
  extractFieldErrors,
  getDefaultBrowserTimezone,
} from '../authSchemas';
import { AuthLayout } from '../components/AuthLayout';
import { PasswordRequirements } from '../components/PasswordRequirements';
import { useAuth } from '../useAuth';

export function AcceptInvitePage() {
  const { acceptInvitation } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [token, setToken] = useState(() => searchParams.get('token') ?? '');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [timezone, setTimezone] = useState(() => getDefaultBrowserTimezone());
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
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

    const parsed = acceptInviteFormSchema.safeParse({
      token,
      firstName,
      lastName,
      timezone,
      password,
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
      await acceptInvitation({
        token: parsed.data.token,
        firstName: parsed.data.firstName,
        lastName: parsed.data.lastName,
        timezone: parsed.data.timezone,
        password: parsed.data.password,
      });
      navigate('/', { replace: true });
    } catch (error) {
      setApiError(
        error instanceof ApiError
          ? error
          : new ApiError('Unable to accept invitation. Please verify your token.', 500)
      );
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <AuthLayout
      viewKey="accept-invite-view"
      title="Accept Invitation"
      subtitle="Join an existing workforce organization with your administrator-issued invite token."
      footer={
        <p>
          Already active?{' '}
          <Link
            to="/login"
            className="font-sratome text-xs font-bold uppercase tracking-wider text-foreground hover:text-primary hover:underline ml-1"
          >
            Sign In Instead
          </Link>
        </p>
      }
    >
      <AlertBanner
        variant="info"
        message="Organization membership and role are bound strictly to your invitation token on the server."
      />

      {apiError && (
        <AlertBanner
          variant="error"
          title={apiError.isNetworkError ? 'Connection error' : 'Invitation could not be accepted'}
          message={apiError.message}
          fieldErrors={apiError.fieldErrors}
        />
      )}

      <form noValidate onSubmit={handleSubmit} className="space-y-3.5">
        <Input
          id="invite-token"
          label="Invitation Token"
          compactLabel
          leftIcon={<KeyRound className="w-4 h-4" aria-hidden="true" />}
          placeholder="Paste your invitation token"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          error={fieldErrors.token}
          disabled={isSubmitting}
          required
        />

        <div className="grid grid-cols-2 gap-2.5">
          <Input
            id="invite-first-name"
            label="First Name"
            compactLabel
            autoComplete="given-name"
            value={firstName}
            onChange={(e) => setFirstName(e.target.value)}
            error={fieldErrors.firstName}
            disabled={isSubmitting}
            required
          />

          <Input
            id="invite-last-name"
            label="Last Name"
            compactLabel
            autoComplete="family-name"
            value={lastName}
            onChange={(e) => setLastName(e.target.value)}
            error={fieldErrors.lastName}
            disabled={isSubmitting}
            required
          />
        </div>

        <Input
          id="invite-timezone"
          label="IANA Timezone"
          compactLabel
          placeholder="UTC"
          value={timezone}
          onChange={(e) => setTimezone(e.target.value)}
          error={fieldErrors.timezone}
          disabled={isSubmitting}
          required
        />

        <Input
          id="invite-password"
          label="Password"
          compactLabel
          type="password"
          autoComplete="new-password"
          placeholder="••••••••••••"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={fieldErrors.password}
          disabled={isSubmitting}
          required
        />

        <PasswordRequirements password={password} />

        <Input
          id="invite-confirm-password"
          label="Confirm Password"
          compactLabel
          type="password"
          autoComplete="new-password"
          placeholder="••••••••••••"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          error={fieldErrors.confirmPassword}
          disabled={isSubmitting}
          required
        />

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
                <span>Joining Organization...</span>
              </>
            ) : (
              <>
                <span>Accept Invitation</span>
                <ArrowRight className="w-3.5 h-3.5 ml-1" aria-hidden="true" />
              </>
            )}
          </motion.button>
        </div>
      </form>
    </AuthLayout>
  );
}
