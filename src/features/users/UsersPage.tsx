import {
  Edit3,
  MailPlus,
  Search,
  ShieldAlert,
  UserCheck,
  UserCog,
  Users,
  UserX,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardContent } from '../../components/ui/Card';
import { AlertBanner, FormError } from '../../components/ui/FormError';
import { Input } from '../../components/ui/Input';
import { LoadingIndicator } from '../../components/ui/LoadingIndicator';
import { Modal } from '../../components/ui/Modal';
import { useToast } from '../../components/ui/useToast';
import { ApiError } from '../../lib/apiClient';
import type { UserRole } from '../../types/auth';
import type { OrganizationUserSummary } from '../../types/workforce';
import { useAuth } from '../auth/useAuth';
import { useDepartmentsList } from '../departments/useDepartments';
import { useUserMutations, useUsersList } from './useUsers';
import { inviteUserSchema, updateUserSchema } from './usersSchemas';

const ROLE_BADGE_VARIANT: Record<UserRole, 'purple' | 'amber' | 'teal'> = {
  ADMIN: 'purple',
  MANAGER: 'amber',
  EMPLOYEE: 'teal',
};

function getInitials(firstName: string, lastName: string): string {
  return `${firstName[0] ?? ''}${lastName[0] ?? ''}`.toUpperCase() || 'U';
}

export function UsersPage() {
  const { user: currentUser } = useAuth();
  const { showSuccess, showError } = useToast();
  const isAdmin = currentUser?.role === 'ADMIN';

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | UserRole>('ALL');
  const [departmentFilter, setDepartmentFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'true' | 'false'>('ALL');
  const [page, setPage] = useState(1);

  const usersQuery = useUsersList({
    page,
    limit: 20,
    role: roleFilter === 'ALL' ? undefined : roleFilter,
    departmentId: departmentFilter === 'ALL' ? undefined : departmentFilter,
    isActive: statusFilter === 'ALL' ? undefined : statusFilter,
    search: search.trim() || undefined,
  });

  const departmentsQuery = useDepartmentsList({ page: 1, limit: 100 });
  const { inviteMutation, updateMutation, statusMutation } = useUserMutations();

  // Invite modal state
  const [isInviteOpen, setIsInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<UserRole>('EMPLOYEE');
  const [inviteDepartmentId, setInviteDepartmentId] = useState('');
  const [inviteErrors, setInviteErrors] = useState<Record<string, string>>({});
  const [inviteApiError, setInviteApiError] = useState<string | null>(null);
  const [lastInvitedInfo, setLastInvitedInfo] = useState<{
    email: string;
    role: UserRole;
    expiresAt: string;
  } | null>(null);

  // Edit modal state
  const [editingUser, setEditingUser] = useState<OrganizationUserSummary | null>(null);
  const [editFirstName, setEditFirstName] = useState('');
  const [editLastName, setEditLastName] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('EMPLOYEE');
  const [editDepartmentId, setEditDepartmentId] = useState('');
  const [editTimezone, setEditTimezone] = useState('UTC');
  const [editErrors, setEditErrors] = useState<Record<string, string>>({});
  const [editApiError, setEditApiError] = useState<string | null>(null);

  // Activate/Deactivate confirm state
  const [statusTarget, setStatusTarget] = useState<OrganizationUserSummary | null>(null);
  const [statusApiError, setStatusApiError] = useState<string | null>(null);

  const departments = departmentsQuery.data?.items ?? [];
  const users = usersQuery.data?.items ?? [];
  const pagination = usersQuery.data?.pagination;

  const openInviteModal = () => {
    setInviteEmail('');
    setInviteRole('EMPLOYEE');
    setInviteDepartmentId('');
    setInviteErrors({});
    setInviteApiError(null);
    setIsInviteOpen(true);
  };

  const openEditModal = (target: OrganizationUserSummary) => {
    setEditingUser(target);
    setEditFirstName(target.firstName);
    setEditLastName(target.lastName);
    setEditRole(target.role);
    setEditDepartmentId(target.departmentId ?? '');
    setEditTimezone(target.timezone);
    setEditErrors({});
    setEditApiError(null);
  };

  const handleInviteSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setInviteErrors({});
    setInviteApiError(null);

    const parsed = inviteUserSchema.safeParse({
      email: inviteEmail,
      role: inviteRole,
      departmentId: inviteDepartmentId,
    });

    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!nextErrors[key]) nextErrors[key] = issue.message;
      }
      setInviteErrors(nextErrors);
      return;
    }

    try {
      const res = await inviteMutation.mutateAsync({
        email: parsed.data.email,
        role: parsed.data.role,
        departmentId: parsed.data.departmentId ? parsed.data.departmentId : null,
      });
      setIsInviteOpen(false);
      setLastInvitedInfo({
        email: res.invitation.email,
        role: res.invitation.role,
        expiresAt: res.invitation.expiresAt,
      });
      showSuccess('Invitation Created', `48-hour invitation generated for ${res.invitation.email}.`);
    } catch (error) {
      setInviteApiError(
        error instanceof ApiError ? error.message : 'Unable to send user invitation.'
      );
    }
  };

  const handleEditSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!editingUser) return;
    setEditErrors({});
    setEditApiError(null);

    const parsed = updateUserSchema.safeParse({
      firstName: editFirstName,
      lastName: editLastName,
      role: editRole,
      departmentId: editDepartmentId,
      timezone: editTimezone,
    });

    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!nextErrors[key]) nextErrors[key] = issue.message;
      }
      setEditErrors(nextErrors);
      return;
    }

    try {
      await updateMutation.mutateAsync({
        id: editingUser.id,
        payload: {
          firstName: parsed.data.firstName,
          lastName: parsed.data.lastName,
          role: parsed.data.role,
          departmentId: parsed.data.departmentId ? parsed.data.departmentId : null,
          timezone: parsed.data.timezone,
        },
      });
      setEditingUser(null);
      showSuccess('User Updated', `${parsed.data.firstName} ${parsed.data.lastName} updated.`);
    } catch (error) {
      setEditApiError(error instanceof ApiError ? error.message : 'Unable to update user.');
    }
  };

  const handleStatusConfirm = async () => {
    if (!statusTarget) return;
    setStatusApiError(null);
    const nextActive = !statusTarget.isActive;

    try {
      await statusMutation.mutateAsync({ id: statusTarget.id, isActive: nextActive });
      showSuccess(
        nextActive ? 'User Activated' : 'User Deactivated',
        `${statusTarget.firstName} ${statusTarget.lastName} is now ${nextActive ? 'active' : 'inactive'}.`
      );
      setStatusTarget(null);
    } catch (error) {
      const message =
        error instanceof ApiError ? error.message : 'Unable to update user account status.';
      setStatusApiError(message);
      showError('Status Update Failed', message);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 sm:p-6 bg-card border border-border/80 rounded-2xl shadow-neu">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-sans font-extrabold text-foreground tracking-tight">
              Manage Users & Invites
            </h1>
            <Badge variant="brand">
              <Users className="w-3.5 h-3.5 mr-1" aria-hidden="true" />
              {pagination?.total ?? users.length} Users
            </Badge>
            {!isAdmin && <Badge variant="neutral">Read-Only View</Badge>}
          </div>
          <p className="text-xs sm:text-sm text-muted-foreground mt-1">
            Review organization accounts, assign departments, manage roles, and issue invite-only
            member tokens.
          </p>
        </div>

        {isAdmin && (
          <Button variant="primary" onClick={openInviteModal} className="shrink-0">
            <MailPlus className="w-4 h-4" aria-hidden="true" />
            <span>Invite Member</span>
          </Button>
        )}
      </div>

      {lastInvitedInfo && (
        <AlertBanner
          variant="info"
          title="Invitation Created"
          message={`Invitation issued for ${lastInvitedInfo.email} (${lastInvitedInfo.role}), valid until ${new Date(
            lastInvitedInfo.expiresAt
          ).toLocaleString()}. Note: Outbound email delivery requires SMTP/mailer transport in deployment.`}
        />
      )}

      {/* Search & Filters */}
      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-center">
          <div className="relative lg:col-span-2">
            <Search
              className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="text"
              aria-label="Search users"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
              placeholder="Search name or email..."
              className="w-full bg-background border border-border rounded-xl pl-9 pr-4 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary shadow-neu-inset"
            />
          </div>

          <select
            aria-label="Filter by role"
            value={roleFilter}
            onChange={(event) => {
              setRoleFilter(event.target.value as 'ALL' | UserRole);
              setPage(1);
            }}
            className="w-full bg-background border border-border rounded-xl px-3 py-2 text-xs text-foreground focus:outline-none focus:border-primary"
          >
            <option value="ALL">All Roles</option>
            <option value="ADMIN">ADMIN</option>
            <option value="MANAGER">MANAGER</option>
            <option value="EMPLOYEE">EMPLOYEE</option>
          </select>

          <select
            aria-label="Filter by department"
            value={departmentFilter}
            onChange={(event) => {
              setDepartmentFilter(event.target.value);
              setPage(1);
            }}
            className="w-full bg-background border border-border rounded-xl px-3 py-2 text-xs text-foreground focus:outline-none focus:border-primary"
          >
            <option value="ALL">All Departments</option>
            {departments.map((dept) => (
              <option key={dept.id} value={dept.id}>
                {dept.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by account status"
            value={statusFilter}
            onChange={(event) => {
              setStatusFilter(event.target.value as 'ALL' | 'true' | 'false');
              setPage(1);
            }}
            className="w-full bg-background border border-border rounded-xl px-3 py-2 text-xs text-foreground focus:outline-none focus:border-primary"
          >
            <option value="ALL">All Statuses</option>
            <option value="true">Active Only</option>
            <option value="false">Inactive Only</option>
          </select>
        </div>
      </Card>

      {/* Main Content States */}
      {usersQuery.isLoading ? (
        <LoadingIndicator label="Loading organization directory..." />
      ) : usersQuery.isError ? (
        <AlertBanner
          variant="error"
          title="Unable to load users"
          message={
            usersQuery.error instanceof Error
              ? usersQuery.error.message
              : 'Failed to retrieve organization members.'
          }
        >
          <Button variant="outline" size="sm" onClick={() => void usersQuery.refetch()}>
            Retry
          </Button>
        </AlertBanner>
      ) : users.length === 0 ? (
        <Card className="p-8 text-center">
          <p className="text-sm font-semibold text-foreground">No matching users found</p>
          <p className="text-xs text-muted-foreground mt-1">
            Adjust your search criteria or invite a new member to this organization.
          </p>
        </Card>
      ) : (
        <>
          {/* Mobile Cards (< md) */}
          <div className="grid grid-cols-1 gap-3 md:hidden">
            {users.map((member) => {
              const isSelf = member.id === currentUser?.id;
              return (
                <Card key={member.id} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center text-xs font-bold shrink-0">
                        {getInitials(member.firstName, member.lastName)}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-foreground truncate">
                          {member.firstName} {member.lastName}
                          {isSelf && ' (You)'}
                        </p>
                        <p className="text-[11px] text-muted-foreground truncate">{member.email}</p>
                      </div>
                    </div>
                    <Badge variant={member.isActive ? 'emerald' : 'neutral'}>
                      {member.isActive ? 'Active' : 'Inactive'}
                    </Badge>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/60 text-xs">
                    <div className="flex items-center gap-2">
                      <Badge variant={ROLE_BADGE_VARIANT[member.role]}>{member.role}</Badge>
                      <span className="text-[11px] text-muted-foreground">
                        {member.department?.name ?? 'No department'}
                      </span>
                    </div>
                    {isAdmin && (
                      <div className="flex items-center gap-1.5">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => openEditModal(member)}
                          aria-label={`Edit ${member.firstName} ${member.lastName}`}
                        >
                          Edit
                        </Button>
                        <Button
                          variant={member.isActive ? 'danger' : 'success'}
                          size="sm"
                          disabled={isSelf && member.isActive}
                          onClick={() => {
                            setStatusApiError(null);
                            setStatusTarget(member);
                          }}
                        >
                          {member.isActive ? 'Deactivate' : 'Activate'}
                        </Button>
                      </div>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>

          {/* Desktop Table (md+) */}
          <Card className="hidden md:block p-0 overflow-hidden">
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full min-w-[740px] text-left">
                <thead className="bg-secondary/60 text-[10px] uppercase tracking-wider text-muted-foreground border-b border-border/70">
                  <tr>
                    <th className="px-5 py-3.5 font-bold">Member</th>
                    <th className="px-5 py-3.5 font-bold">Role</th>
                    <th className="px-5 py-3.5 font-bold">Department</th>
                    <th className="px-5 py-3.5 font-bold">Timezone</th>
                    <th className="px-5 py-3.5 font-bold">Status</th>
                    {isAdmin && <th className="px-5 py-3.5 font-bold text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70 text-xs">
                  {users.map((member) => {
                    const isSelf = member.id === currentUser?.id;
                    return (
                      <tr key={member.id} className="hover:bg-secondary/30 transition-colors">
                        <td className="px-5 py-4">
                          <div className="flex items-center gap-3">
                            <span className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center text-xs font-bold shrink-0">
                              {getInitials(member.firstName, member.lastName)}
                            </span>
                            <div>
                              <span className="block font-bold text-foreground">
                                {member.firstName} {member.lastName}
                                {isSelf && (
                                  <span className="ml-1.5 text-[10px] font-semibold text-primary">
                                    (You)
                                  </span>
                                )}
                              </span>
                              <span className="block text-[11px] text-muted-foreground">
                                {member.email}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="px-5 py-4">
                          <Badge variant={ROLE_BADGE_VARIANT[member.role]}>
                            <UserCog className="w-3 h-3 mr-1" aria-hidden="true" />
                            {member.role}
                          </Badge>
                        </td>
                        <td className="px-5 py-4 text-foreground">
                          {member.department ? member.department.name : 'Unassigned'}
                        </td>
                        <td className="px-5 py-4 text-muted-foreground">{member.timezone}</td>
                        <td className="px-5 py-4">
                          <Badge variant={member.isActive ? 'emerald' : 'neutral'}>
                            {member.isActive ? 'Active' : 'Inactive'}
                          </Badge>
                        </td>
                        {isAdmin && (
                          <td className="px-5 py-4 text-right">
                            <div className="inline-flex items-center gap-2">
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => openEditModal(member)}
                                aria-label={`Edit ${member.firstName} ${member.lastName}`}
                              >
                                <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                                Edit
                              </Button>
                              <Button
                                variant={member.isActive ? 'outline' : 'success'}
                                size="sm"
                                disabled={isSelf && member.isActive}
                                title={
                                  isSelf && member.isActive
                                    ? 'Administrators cannot deactivate their own account'
                                    : undefined
                                }
                                onClick={() => {
                                  setStatusApiError(null);
                                  setStatusTarget(member);
                                }}
                                aria-label={`${member.isActive ? 'Deactivate' : 'Activate'} ${
                                  member.firstName
                                } ${member.lastName}`}
                              >
                                {member.isActive ? (
                                  <>
                                    <UserX className="w-3.5 h-3.5 text-[#C25B4E]" aria-hidden="true" />
                                    Deactivate
                                  </>
                                ) : (
                                  <>
                                    <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                                    Activate
                                  </>
                                )}
                              </Button>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </CardContent>
          </Card>

          {pagination && pagination.totalPages > 1 && (
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>
                Page {pagination.page} of {pagination.totalPages} ({pagination.total} total)
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={pagination.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </>
      )}

      {/* Invite User Modal (ADMIN only) */}
      <Modal
        isOpen={isInviteOpen}
        onClose={() => setIsInviteOpen(false)}
        title="Invite Organization Member"
        subtitle="Generates a single-use hashed invitation token valid for 48 hours."
        icon={<MailPlus className="w-4 h-4" aria-hidden="true" />}
      >
        <form noValidate onSubmit={(e) => void handleInviteSubmit(e)} className="space-y-4">
          {inviteApiError && <AlertBanner variant="error" message={inviteApiError} />}

          <Input
            id="invite-email"
            label="Work Email"
            type="email"
            required
            placeholder="teammate@organization.com"
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
            error={inviteErrors.email}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label
                htmlFor="invite-role"
                className="block font-sratome font-bold uppercase tracking-wider text-muted-foreground text-[11px]"
              >
                Assigned Role
              </label>
              <select
                id="invite-role"
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as UserRole)}
                className="w-full bg-background border border-border rounded-xl px-3 py-2.5 text-xs text-foreground focus:outline-none focus:border-primary"
              >
                <option value="EMPLOYEE">EMPLOYEE</option>
                <option value="MANAGER">MANAGER</option>
                <option value="ADMIN">ADMIN</option>
              </select>
              <FormError message={inviteErrors.role} />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="invite-department"
                className="block font-sratome font-bold uppercase tracking-wider text-muted-foreground text-[11px]"
              >
                Department (Optional)
              </label>
              <select
                id="invite-department"
                value={inviteDepartmentId}
                onChange={(e) => setInviteDepartmentId(e.target.value)}
                className="w-full bg-background border border-border rounded-xl px-3 py-2.5 text-xs text-foreground focus:outline-none focus:border-primary"
              >
                <option value="">No Department</option>
                {departments.map((dept) => (
                  <option key={dept.id} value={dept.id}>
                    {dept.name}
                  </option>
                ))}
              </select>
              <FormError message={inviteErrors.departmentId} />
            </div>
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setIsInviteOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={inviteMutation.isPending}>
              Send Invitation
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit User Modal (ADMIN only) */}
      <Modal
        isOpen={Boolean(editingUser)}
        onClose={() => setEditingUser(null)}
        title="Edit Member Account"
        subtitle={editingUser ? editingUser.email : undefined}
        icon={<UserCog className="w-4 h-4" aria-hidden="true" />}
      >
        <form noValidate onSubmit={(e) => void handleEditSubmit(e)} className="space-y-4">
          {editApiError && <AlertBanner variant="error" message={editApiError} />}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              id="edit-first-name"
              label="First Name"
              required
              value={editFirstName}
              onChange={(e) => setEditFirstName(e.target.value)}
              error={editErrors.firstName}
            />
            <Input
              id="edit-last-name"
              label="Last Name"
              required
              value={editLastName}
              onChange={(e) => setEditLastName(e.target.value)}
              error={editErrors.lastName}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label
                htmlFor="edit-role"
                className="block font-sratome font-bold uppercase tracking-wider text-muted-foreground text-[11px]"
              >
                Role
              </label>
              <select
                id="edit-role"
                value={editRole}
                onChange={(e) => setEditRole(e.target.value as UserRole)}
                className="w-full bg-background border border-border rounded-xl px-3 py-2.5 text-xs text-foreground focus:outline-none focus:border-primary"
              >
                <option value="EMPLOYEE">EMPLOYEE</option>
                <option value="MANAGER">MANAGER</option>
                <option value="ADMIN">ADMIN</option>
              </select>
              <FormError message={editErrors.role} />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="edit-department"
                className="block font-sratome font-bold uppercase tracking-wider text-muted-foreground text-[11px]"
              >
                Department
              </label>
              <select
                id="edit-department"
                value={editDepartmentId}
                onChange={(e) => setEditDepartmentId(e.target.value)}
                className="w-full bg-background border border-border rounded-xl px-3 py-2.5 text-xs text-foreground focus:outline-none focus:border-primary"
              >
                <option value="">Unassigned</option>
                {departments.map((dept) => (
                  <option key={dept.id} value={dept.id}>
                    {dept.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <Input
            id="edit-timezone"
            label="Timezone"
            required
            value={editTimezone}
            onChange={(e) => setEditTimezone(e.target.value)}
            error={editErrors.timezone}
          />

          {editingUser && editRole !== editingUser.role && (
            <AlertBanner
              variant="warning"
              message="Changing a member's role immediately increments their tokenVersion and revokes all active refresh tokens."
            />
          )}

          <div className="pt-2 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setEditingUser(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={updateMutation.isPending}>
              Save Changes
            </Button>
          </div>
        </form>
      </Modal>

      {/* Activate / Deactivate Confirmation Modal */}
      <Modal
        isOpen={Boolean(statusTarget)}
        onClose={() => setStatusTarget(null)}
        title={statusTarget?.isActive ? 'Deactivate User Account' : 'Reactivate User Account'}
        subtitle={
          statusTarget ? `${statusTarget.firstName} ${statusTarget.lastName} (${statusTarget.email})` : undefined
        }
        icon={<ShieldAlert className="w-4 h-4" aria-hidden="true" />}
      >
        <div className="space-y-4 text-xs text-muted-foreground">
          {statusApiError && <AlertBanner variant="error" message={statusApiError} />}

          {statusTarget?.isActive ? (
            <p>
              Deactivating this account immediately increments <code className="font-mono">tokenVersion</code>, revokes
              all active refresh tokens, and unregisters push device tokens. The organization must retain at least one
              active <strong className="text-foreground">ADMIN</strong>.
            </p>
          ) : (
            <p>
              Reactivating this user restores their ability to authenticate with their assigned role and department.
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setStatusTarget(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant={statusTarget?.isActive ? 'danger' : 'success'}
              isLoading={statusMutation.isPending}
              onClick={() => void handleStatusConfirm()}
            >
              {statusTarget?.isActive ? 'Confirm Deactivate' : 'Confirm Activate'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export default UsersPage;
