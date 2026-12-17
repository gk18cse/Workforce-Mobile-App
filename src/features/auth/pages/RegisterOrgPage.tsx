import { motion } from 'framer-motion';
import { ArrowRight, Loader2 } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertBanner } from '../../../components/ui/FormError';
import { Input } from '../../../components/ui/Input';
import { ApiError } from '../../../lib/apiClient';
import {
  extractFieldErrors,
  getDefaultBrowserTimezone,
  registerOrgFormSchema,
} from '../authSchemas';
import { AuthLayout } from '../components/AuthLayout';
import { PasswordRequirements } from '../components/PasswordRequirements';
import { useAuth } from '../useAuth';

export function RegisterOrgPage() {
  const { registerOrganization } = useAuth();
  const navigate = useNavigate();

  const [organizationName, setOrganizationName] = useState('');
  const [organizationSlug, setOrganizationSlug] = useState('');
  const [timezone, setTimezone] = useState(() => getDefaultBrowserTimezone());
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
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

    const parsed = registerOrgFormSchema.safeParse({
      organizationName,
      organizationSlug,
      timezone,
      firstName,
      lastName,
      email,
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
      await registerOrganization({
        organizationName: parsed.data.organizationName,
        ...(parsed.data.organizationSlug ? { organizationSlug: parsed.data.organizationSlug } : {}),
        timezone: parsed.data.timezone,
        firstName: parsed.data.firstName,
        lastName: parsed.data.lastName,
        email: parsed.data.email,
        password: parsed.data.password,
      });
      navigate('/', { replace: true });
    } catch (error) {
      setApiError(
        error instanceof ApiError
          ? error
          : new ApiError('Organization registration failed. Please try again.', 500)
      );
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <AuthLayout
      viewKey="register-org-view"
      title="Create Organization"
      subtitle="Registers a new enterprise workspace and provisions its initial Admin account."
      footer={
        <p>
          Already registered?{' '}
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
          title={apiError.isNetworkError ? 'Connection error' : 'Registration failed'}
          message={apiError.message}
          fieldErrors={apiError.fieldErrors}
        />
      )}

      <form noValidate onSubmit={handleSubmit} className="space-y-3.5">
        <Input
          id="reg-org-name"
          label="Organization Name"
          compactLabel
          placeholder="Northstar Field Operations"
          value={organizationName}
          onChange={(e) => setOrganizationName(e.target.value)}
          error={fieldErrors.organizationName}
          disabled={isSubmitting}
          required
        />

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <Input
            id="reg-org-slug"
            label="Workspace Slug (optional)"
            compactLabel
            placeholder="northstar-ops"
            helperText="Auto-generated if blank"
            value={organizationSlug}
            onChange={(e) => setOrganizationSlug(e.target.value)}
            error={fieldErrors.organizationSlug}
            disabled={isSubmitting}
          />

          <Input
            id="reg-timezone"
            label="IANA Timezone"
            compactLabel
            placeholder="UTC"
            helperText="e.g. UTC, Asia/Kolkata"
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
            error={fieldErrors.timezone}
            disabled={isSubmitting}
            required
          />
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <Input
            id="reg-first-name"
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
            id="reg-last-name"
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
          id="reg-email"
          label="Work Email"
          compactLabel
          type="email"
          autoComplete="email"
          placeholder="admin@organization.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={fieldErrors.email}
          disabled={isSubmitting}
          required
        />

        <Input
          id="reg-password"
          label="Password (8+ Chars)"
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
          id="reg-confirm-password"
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
                <span>Creating Organization...</span>
              </>
            ) : (
              <>
                <span>Create Organization</span>
                <ArrowRight className="w-3.5 h-3.5 ml-1" aria-hidden="true" />
              </>
            )}
          </motion.button>
        </div>
      </form>
    </AuthLayout>
  );
}
