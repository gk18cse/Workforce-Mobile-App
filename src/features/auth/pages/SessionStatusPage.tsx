import { Building2, LogOut, RefreshCw, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { AnimatedBackground } from '../../../components/ui/AnimatedBackground';
import { Badge, type BadgeVariant } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../../components/ui/Card';
import { AlertBanner } from '../../../components/ui/FormError';
import { ThemeToggle } from '../../../components/ui/ThemeToggle';
import { ApiError } from '../../../lib/apiClient';
import { sessionTokenStore } from '../../../lib/secureStorage';
import type { UserRole } from '../../../types/auth';
import { useAuth } from '../useAuth';

const ROLE_BADGE_VARIANT: Record<UserRole, BadgeVariant> = {
  ADMIN: 'brand',
  MANAGER: 'amber',
  EMPLOYEE: 'emerald',
};

export function SessionStatusPage() {
  const { user, signOut, reloadProfile } = useAuth();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  if (!user) {
    return null;
  }

  async function handleReloadProfile() {
    setFeedback(null);
    setIsRefreshing(true);
    try {
      await reloadProfile();
      setFeedback({ type: 'success', message: 'Profile verified against /api/v1/auth/me.' });
    } catch (error) {
      const msg =
        error instanceof ApiError ? error.message : 'Unable to refresh user profile.';
      setFeedback({ type: 'error', message: msg });
    } finally {
      setIsRefreshing(false);
    }
  }

  async function handleSignOut() {
    setIsSigningOut(true);
    try {
      await signOut();
    } finally {
      setIsSigningOut(false);
    }
  }

  return (
    <div className="relative min-h-screen w-full bg-background text-foreground flex flex-col transition-colors duration-300">
      <AnimatedBackground />

      <header className="relative z-20 w-full px-6 py-4 flex items-center justify-between">
        <div className="flex items-center space-x-3">
          <div className="w-8 h-8 rounded-xl bg-primary flex items-center justify-center text-white font-bold text-sm shadow-md">
            W
          </div>
          <span className="font-sans font-bold text-sm tracking-tight text-foreground flex items-center gap-1.5">
            WorkFlow{' '}
            <span className="text-primary font-extrabold text-[10px] px-1.5 py-0.5 rounded-md bg-primary/10 border border-primary/20">
              PRO
            </span>
          </span>
        </div>

        <ThemeToggle />
      </header>

      <main className="relative z-10 flex-1 flex items-center justify-center px-4 py-8">
        <Card variant="raised" className="w-full max-w-lg p-6 sm:p-8 space-y-5">
          <CardHeader className="flex-row items-start justify-between gap-4 space-y-0">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
                <ShieldCheck className="h-6 w-6" aria-hidden="true" />
              </div>
              <div>
                <CardTitle className="font-sratome uppercase tracking-wider text-base">
                  Authenticated Session
                </CardTitle>
                <CardDescription>Verified via /api/v1/auth/me</CardDescription>
              </div>
            </div>

            <Badge variant={ROLE_BADGE_VARIANT[user.role]}>{user.role}</Badge>
          </CardHeader>

          <CardContent className="space-y-4 pt-1">
            {feedback && <AlertBanner variant={feedback.type} message={feedback.message} />}

            <dl className="divide-y divide-border/70 rounded-xl border border-border bg-background/70 px-4 text-xs shadow-neu-inset">
              <div className="flex justify-between gap-4 py-3">
                <dt className="font-sratome text-[10px] uppercase tracking-wider text-muted-foreground">
                  User
                </dt>
                <dd className="text-right font-semibold text-foreground">
                  {user.firstName} {user.lastName}
                </dd>
              </div>
              <div className="flex justify-between gap-4 py-3">
                <dt className="font-sratome text-[10px] uppercase tracking-wider text-muted-foreground">
                  Email
                </dt>
                <dd className="text-right font-medium text-foreground">{user.email}</dd>
              </div>
              <div className="flex justify-between gap-4 py-3">
                <dt className="flex items-center gap-1.5 font-sratome text-[10px] uppercase tracking-wider text-muted-foreground">
                  <Building2 className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  Organization
                </dt>
                <dd className="text-right font-medium text-foreground">
                  {user.organization?.name ?? user.organizationId}
                  {user.organization?.slug ? ` (${user.organization.slug})` : ''}
                </dd>
              </div>
              {user.department && (
                <div className="flex justify-between gap-4 py-3">
                  <dt className="font-sratome text-[10px] uppercase tracking-wider text-muted-foreground">
                    Department
                  </dt>
                  <dd className="text-right font-medium text-foreground">{user.department.name}</dd>
                </div>
              )}
              <div className="flex justify-between gap-4 py-3">
                <dt className="font-sratome text-[10px] uppercase tracking-wider text-muted-foreground">
                  Timezone
                </dt>
                <dd className="text-right font-medium text-foreground">{user.timezone}</dd>
              </div>
              <div className="flex justify-between gap-4 py-3">
                <dt className="font-sratome text-[10px] uppercase tracking-wider text-muted-foreground">
                  Token Adapter
                </dt>
                <dd className="text-right font-mono text-[11px] text-muted-foreground">
                  {sessionTokenStore.getAdapterKind()}
                </dd>
              </div>
            </dl>

            <p className="rounded-xl border border-border/80 bg-secondary/60 px-3.5 py-2.5 text-xs text-muted-foreground">
              Phase 6 authentication foundation active. Role-based dashboards and navigation shell
              will be added in Phase 7.
            </p>

            <div className="flex flex-col gap-3 sm:flex-row pt-1">
              <Button
                type="button"
                variant="secondary"
                onClick={handleReloadProfile}
                disabled={isRefreshing || isSigningOut}
                className="flex-1"
              >
                <RefreshCw
                  className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                {isRefreshing ? 'Verifying...' : 'Verify Session'}
              </Button>

              <Button
                type="button"
                variant="primary"
                onClick={handleSignOut}
                disabled={isSigningOut || isRefreshing}
                className="flex-1"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                {isSigningOut ? 'Signing out...' : 'Sign out'}
              </Button>
            </div>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
