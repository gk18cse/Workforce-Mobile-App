import { Building2, KeyRound, ShieldCheck, Smartphone, User } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTheme } from '../../app/useTheme';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../components/ui/Card';
import { AlertBanner, FormError } from '../../components/ui/FormError';
import { Input } from '../../components/ui/Input';
import { LoadingIndicator } from '../../components/ui/LoadingIndicator';
import { useToast } from '../../components/ui/useToast';
import { ApiError } from '../../lib/apiClient';
import {
  registerAndroidPushNotifications,
  unregisterAndroidPushNotifications,
  usePushRegistrationStatus,
  type PushRegistrationState,
} from '../../lib/pushNotifications';
import type { OrganizationSettings, SettingsProfile } from '../../types/workforce';
import { useAuth } from '../auth/useAuth';
import { PanelErrorState } from '../dashboard/components/DashboardWidgets';
import {
  changePasswordSettingsSchema,
  organizationSettingsSchema,
  profileSettingsSchema,
} from './settingsSchemas';
import {
  useOrganizationSettings,
  useProfileSettings,
  useSettingsMutations,
} from './useSettings';

function ProfileSettingsSection({
  profile,
  userEmail,
  userRole,
  departmentName,
}: {
  profile: SettingsProfile;
  userEmail: string;
  userRole: string;
  departmentName: string | null;
}) {
  const { setTheme } = useTheme();
  const { showSuccess, showError } = useToast();
  const { updateProfileMutation } = useSettingsMutations();
  const submitLockRef = useRef(false);

  const [firstName, setFirstName] = useState(profile.firstName);
  const [lastName, setLastName] = useState(profile.lastName);
  const [timezone, setTimezone] = useState(profile.timezone || 'UTC');
  const [avatarUrl, setAvatarUrl] = useState(profile.avatarUrl ?? '');
  const [emailNotifications, setEmailNotifications] = useState(
    profile.preference?.emailNotifications ?? true
  );
  const [pushNotifications, setPushNotifications] = useState(
    profile.preference?.pushNotifications ?? true
  );
  const [themePref, setThemePref] = useState<'system' | 'light' | 'dark'>(
    profile.preference?.theme ?? 'system'
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || updateProfileMutation.isPending) return;

    setFormError(null);
    setSuccessMsg(null);

    const parsed = profileSettingsSchema.safeParse({
      firstName,
      lastName,
      timezone,
      avatarUrl,
      emailNotifications,
      pushNotifications,
      theme: themePref,
    });

    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Check profile fields and try again.');
      return;
    }

    submitLockRef.current = true;
    try {
      await updateProfileMutation.mutateAsync({
        firstName: parsed.data.firstName,
        lastName: parsed.data.lastName,
        timezone: parsed.data.timezone,
        avatarUrl: parsed.data.avatarUrl.length > 0 ? parsed.data.avatarUrl : null,
        preferences: {
          emailNotifications: parsed.data.emailNotifications,
          pushNotifications: parsed.data.pushNotifications,
          theme: parsed.data.theme,
        },
      });
      setTheme(parsed.data.theme);
      setSuccessMsg('Profile and preferences saved.');
      showSuccess('Profile and preferences updated.');
    } catch (error) {
      const msg = error instanceof ApiError ? error.message : 'Failed to update profile settings.';
      setFormError(msg);
      showError(msg);
    } finally {
      submitLockRef.current = false;
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <User className="w-4 h-4 text-primary" aria-hidden="true" />
            <CardTitle>Profile &amp; Account Preferences</CardTitle>
          </div>
          <Badge variant="brand">{userRole}</Badge>
        </div>
        <CardDescription>
          Update your personal details, notification preferences, and display theme for {userEmail}
          {departmentName ? ` • ${departmentName}` : ''}.
        </CardDescription>
      </CardHeader>

      <CardContent>
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              id="settings-first-name"
              label="First Name"
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              required
            />
            <Input
              id="settings-last-name"
              label="Last Name"
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              id="settings-timezone"
              label="Timezone (IANA)"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              placeholder="e.g. UTC, Asia/Kolkata, America/New_York"
              required
            />
            <Input
              id="settings-avatar-url"
              label="Avatar URL (Optional)"
              value={avatarUrl}
              onChange={(e) => setAvatarUrl(e.target.value)}
              placeholder="https://example.com/avatar.png"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-border/60">
            <label className="flex items-center gap-2.5 p-3 rounded-xl bg-background/70 border border-border/60 text-xs font-medium text-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={emailNotifications}
                onChange={(e) => setEmailNotifications(e.target.checked)}
                className="rounded border-border text-primary focus:ring-primary"
              />
              Email Notifications
            </label>

            <label className="flex items-center gap-2.5 p-3 rounded-xl bg-background/70 border border-border/60 text-xs font-medium text-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={pushNotifications}
                onChange={(e) => setPushNotifications(e.target.checked)}
                className="rounded border-border text-primary focus:ring-primary"
              />
              Push Notifications
            </label>

            <div>
              <label
                htmlFor="settings-theme-select"
                className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1"
              >
                Theme Preference
              </label>
              <select
                id="settings-theme-select"
                value={themePref}
                onChange={(e) =>
                  setThemePref(e.target.value as 'system' | 'light' | 'dark')
                }
                className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
              >
                <option value="system">System Default</option>
                <option value="light">Warm Light</option>
                <option value="dark">Deep Slate Dark</option>
              </select>
            </div>
          </div>

          {formError && <FormError message={formError} />}
          {successMsg && <AlertBanner message={successMsg} variant="success" />}

          <div className="flex justify-end">
            <Button
              type="submit"
              variant="primary"
              disabled={updateProfileMutation.isPending}
              isLoading={updateProfileMutation.isPending}
            >
              Save Profile &amp; Preferences
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function OrganizationSettingsSection({
  organization,
  isAdmin,
}: {
  organization: OrganizationSettings;
  isAdmin: boolean;
}) {
  const { showSuccess, showError } = useToast();
  const { updateOrgMutation } = useSettingsMutations();
  const submitLockRef = useRef(false);

  const [orgName, setOrgName] = useState(organization.name);
  const [orgTimezone, setOrgTimezone] = useState(organization.timezone || 'UTC');
  const [logoUrl, setLogoUrl] = useState(organization.logoUrl ?? '');
  const [formError, setFormError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!isAdmin || submitLockRef.current || updateOrgMutation.isPending) return;

    setFormError(null);
    setSuccessMsg(null);

    const parsed = organizationSettingsSchema.safeParse({
      name: orgName,
      timezone: orgTimezone,
      logoUrl,
    });

    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Invalid organization fields.');
      return;
    }

    submitLockRef.current = true;
    try {
      await updateOrgMutation.mutateAsync({
        name: parsed.data.name,
        timezone: parsed.data.timezone,
        logoUrl: parsed.data.logoUrl.length > 0 ? parsed.data.logoUrl : null,
      });
      setSuccessMsg('Organization metadata updated and audited.');
      showSuccess('Organization settings updated.');
    } catch (error) {
      const msg =
        error instanceof ApiError ? error.message : 'Unable to update organization settings.';
      setFormError(msg);
      showError(msg);
    } finally {
      submitLockRef.current = false;
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-primary" aria-hidden="true" />
            <CardTitle>Organization Settings</CardTitle>
          </div>
          <Badge variant={isAdmin ? 'brand' : 'neutral'}>
            {isAdmin ? 'Admin Editable' : 'Read Only'}
          </Badge>
        </div>
        <CardDescription>
          Organization slug: <span className="font-mono text-foreground">{organization.slug}</span>
        </CardDescription>
      </CardHeader>

      <CardContent>
        {!isAdmin ? (
          <div className="space-y-3">
            <AlertBanner
              variant="info"
              message="Only Organization Admins can modify workspace name, default timezone, or branding metadata."
            />
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-secondary/40 border border-border/60">
                <p className="font-semibold text-muted-foreground">Organization Name</p>
                <p className="font-bold text-foreground mt-0.5">{organization.name}</p>
              </div>
              <div className="p-3 rounded-xl bg-secondary/40 border border-border/60">
                <p className="font-semibold text-muted-foreground">Default Timezone</p>
                <p className="font-bold text-foreground mt-0.5">{organization.timezone}</p>
              </div>
              <div className="p-3 rounded-xl bg-secondary/40 border border-border/60">
                <p className="font-semibold text-muted-foreground">Logo URL</p>
                <p className="font-bold text-foreground mt-0.5 truncate">
                  {organization.logoUrl ?? 'Not configured'}
                </p>
              </div>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Input
                id="org-settings-name"
                label="Organization Name"
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                required
              />
              <Input
                id="org-settings-timezone"
                label="Organization Timezone"
                value={orgTimezone}
                onChange={(e) => setOrgTimezone(e.target.value)}
                required
              />
              <Input
                id="org-settings-logo-url"
                label="Logo URL (Optional)"
                value={logoUrl}
                onChange={(e) => setLogoUrl(e.target.value)}
                placeholder="https://example.com/logo.png"
              />
            </div>

            {formError && <FormError message={formError} />}
            {successMsg && <AlertBanner message={successMsg} variant="success" />}

            <div className="flex justify-end">
              <Button
                type="submit"
                variant="primary"
                disabled={updateOrgMutation.isPending}
                isLoading={updateOrgMutation.isPending}
              >
                Save Organization Settings
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

export function SettingsPage() {
  const navigate = useNavigate();
  const { user, signOut } = useAuth();
  const { showSuccess, showError } = useToast();
  const profileQuery = useProfileSettings();
  const orgQuery = useOrganizationSettings();
  const { changePasswordMutation } = useSettingsMutations();

  const passwordLockRef = useRef(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const isAdmin = user?.role === 'ADMIN';
  const profile = profileQuery.data?.profile;
  const organization = orgQuery.data?.organization;
  const pushStatus = usePushRegistrationStatus();
  const [pushActionBusy, setPushActionBusy] = useState(false);

  const pushBadgeMeta: Record<
    PushRegistrationState,
    { label: string; variant: 'success' | 'warning' | 'danger' | 'brand' | 'neutral' }
  > = {
    registered: { label: 'Android FCM Registered', variant: 'success' },
    'permission-denied': { label: 'Permission Denied', variant: 'warning' },
    'unconfigured-or-failed': { label: 'Push Unavailable', variant: 'danger' },
    registering: { label: 'Registering...', variant: 'brand' },
    idle: { label: 'Not Registered', variant: 'neutral' },
    'web-unsupported': { label: 'Web Browser (Phase 10 Android)', variant: 'neutral' },
  };
  const currentPushBadge = pushBadgeMeta[pushStatus.state];

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (passwordLockRef.current || changePasswordMutation.isPending) return;

    setPasswordError(null);
    const parsed = changePasswordSettingsSchema.safeParse({
      currentPassword,
      newPassword,
      confirmPassword,
    });

    if (!parsed.success) {
      setPasswordError(parsed.error.issues[0]?.message ?? 'Invalid password fields.');
      return;
    }

    passwordLockRef.current = true;
    try {
      const res = await changePasswordMutation.mutateAsync({
        currentPassword: parsed.data.currentPassword,
        newPassword: parsed.data.newPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      showSuccess(res.message);
      await signOut();
      navigate('/login', { replace: true });
    } catch (error) {
      const msg = error instanceof ApiError ? error.message : 'Unable to update password.';
      setPasswordError(msg);
      showError(msg);
    } finally {
      passwordLockRef.current = false;
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-2xl sm:text-3xl font-bold text-foreground">
          Account &amp; Organization Settings
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Manage your profile, notification preferences, password security, and organization
          defaults.
        </p>
      </div>

      {/* Profile & Preferences */}
      {profileQuery.isLoading ? (
        <Card>
          <LoadingIndicator label="Loading profile settings..." />
        </Card>
      ) : profileQuery.isError ? (
        <PanelErrorState
          message={
            profileQuery.error instanceof ApiError
              ? profileQuery.error.message
              : 'Unable to load your profile settings.'
          }
          onRetry={() => void profileQuery.refetch()}
        />
      ) : profile ? (
        <ProfileSettingsSection
          key={`${profile.id}-${profile.updatedAt}`}
          profile={profile}
          userEmail={profile.email}
          userRole={profile.role}
          departmentName={user?.department?.name ?? null}
        />
      ) : null}

      {/* Organization Settings */}
      {orgQuery.isLoading ? (
        <Card>
          <LoadingIndicator label="Loading organization settings..." />
        </Card>
      ) : orgQuery.isError ? (
        <PanelErrorState
          message={
            orgQuery.error instanceof ApiError
              ? orgQuery.error.message
              : 'Unable to load organization settings.'
          }
          onRetry={() => void orgQuery.refetch()}
        />
      ) : organization ? (
        <OrganizationSettingsSection
          key={`${organization.id}-${organization.updatedAt}`}
          organization={organization}
          isAdmin={isAdmin}
        />
      ) : null}

      {/* Password & Session Security */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-primary" aria-hidden="true" />
              <CardTitle>Password &amp; Session Security</CardTitle>
            </div>
            <Badge variant="neutral">
              <ShieldCheck className="w-3.5 h-3.5 mr-1" aria-hidden="true" />
              tokenVersion Protected
            </Badge>
          </div>
          <CardDescription>
            Changing your password rotates your account token version and revokes all active
            refresh sessions. You will be signed out to authenticate with your new password.
          </CardDescription>
        </CardHeader>

        <CardContent>
          <form onSubmit={(e) => void handlePasswordSubmit(e)} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Input
                id="settings-current-password"
                type="password"
                label="Current Password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
              />
              <Input
                id="settings-new-password"
                type="password"
                label="New Password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
              />
              <Input
                id="settings-confirm-password"
                type="password"
                label="Confirm New Password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
            </div>

            {passwordError && <FormError message={passwordError} />}

            <div className="flex justify-end">
              <Button
                type="submit"
                variant="outline"
                disabled={changePasswordMutation.isPending}
                isLoading={changePasswordMutation.isPending}
              >
                Update Password
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Push Device Registration Status */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-primary" aria-hidden="true" />
              <CardTitle>Mobile Push Device Status</CardTitle>
            </div>
            <Badge variant={currentPushBadge.variant}>{currentPushBadge.label}</Badge>
          </div>
          <CardDescription>
            Shows real Android FCM device registration state without simulating delivery in web
            browsers or exposing device tokens.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <AlertBanner
            variant={
              pushStatus.state === 'registered'
                ? 'success'
                : pushStatus.state === 'permission-denied'
                  ? 'warning'
                  : pushStatus.state === 'unconfigured-or-failed'
                    ? 'error'
                    : 'info'
            }
            message={`Profile push preference is ${
              profile?.preference?.pushNotifications === false ? 'disabled' : 'enabled'
            }. ${pushStatus.detailMessage}`}
          />

          {pushStatus.isNativeAndroid && (
            <div className="flex flex-wrap justify-end gap-2">
              {pushStatus.state === 'registered' ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={pushActionBusy}
                  isLoading={pushActionBusy}
                  onClick={() => {
                    setPushActionBusy(true);
                    void unregisterAndroidPushNotifications()
                      .then(() => showSuccess('Android device unregistered from push alerts.'))
                      .finally(() => setPushActionBusy(false));
                  }}
                >
                  Unregister Device
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={pushActionBusy || pushStatus.state === 'registering'}
                  isLoading={pushActionBusy || pushStatus.state === 'registering'}
                  onClick={() => {
                    setPushActionBusy(true);
                    void registerAndroidPushNotifications({ role: user?.role })
                      .finally(() => setPushActionBusy(false));
                  }}
                >
                  Retry Device Registration
                </Button>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
