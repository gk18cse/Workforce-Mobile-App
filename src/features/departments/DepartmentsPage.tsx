import { Building2, Edit3, FolderKanban, Plus, Search, Trash2, Users } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/Card';
import { AlertBanner, FormError } from '../../components/ui/FormError';
import { Input } from '../../components/ui/Input';
import { LoadingIndicator } from '../../components/ui/LoadingIndicator';
import { Modal } from '../../components/ui/Modal';
import { useToast } from '../../components/ui/useToast';
import { ApiError } from '../../lib/apiClient';
import type { DepartmentSummaryItem } from '../../types/workforce';
import { useAuth } from '../auth/useAuth';
import { useUsersList } from '../users/useUsers';
import { departmentFormSchema } from './departmentsSchemas';
import { useDepartmentMutations, useDepartmentsList } from './useDepartments';

export function DepartmentsPage() {
  const { user } = useAuth();
  const { showSuccess, showError } = useToast();
  const isAdmin = user?.role === 'ADMIN';

  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const departmentsQuery = useDepartmentsList({
    page,
    limit: 20,
    search: search.trim() || undefined,
  });
  const activeUsersQuery = useUsersList({ page: 1, limit: 100, isActive: 'true' });
  const { createMutation, updateMutation, deleteMutation } = useDepartmentMutations();

  const [modalMode, setModalMode] = useState<'create' | 'edit' | null>(null);
  const [editingDept, setEditingDept] = useState<DepartmentSummaryItem | null>(null);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [managerId, setManagerId] = useState('');
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [apiError, setApiError] = useState<string | null>(null);

  const [deletingDept, setDeletingDept] = useState<DepartmentSummaryItem | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const departments = departmentsQuery.data?.items ?? [];
  const pagination = departmentsQuery.data?.pagination;
  const assignableUsers = activeUsersQuery.data?.items ?? [];

  const openCreateModal = () => {
    setModalMode('create');
    setEditingDept(null);
    setName('');
    setCode('');
    setManagerId('');
    setFormErrors({});
    setApiError(null);
  };

  const openEditModal = (dept: DepartmentSummaryItem) => {
    setModalMode('edit');
    setEditingDept(dept);
    setName(dept.name);
    setCode(dept.code ?? '');
    setManagerId(dept.managerId ?? '');
    setFormErrors({});
    setApiError(null);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormErrors({});
    setApiError(null);

    const parsed = departmentFormSchema.safeParse({ name, code, managerId });
    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!nextErrors[key]) nextErrors[key] = issue.message;
      }
      setFormErrors(nextErrors);
      return;
    }

    const payload = {
      name: parsed.data.name,
      code: parsed.data.code ? parsed.data.code : null,
      managerId: parsed.data.managerId ? parsed.data.managerId : null,
    };

    try {
      if (modalMode === 'edit' && editingDept) {
        await updateMutation.mutateAsync({ id: editingDept.id, payload });
        showSuccess('Department Updated', `${payload.name} has been updated.`);
      } else {
        await createMutation.mutateAsync(payload);
        showSuccess('Department Created', `${payload.name} added to organization.`);
      }
      setModalMode(null);
      setEditingDept(null);
    } catch (error) {
      setApiError(
        error instanceof ApiError ? error.message : 'Unable to save department changes.'
      );
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deletingDept) return;
    setDeleteError(null);
    try {
      await deleteMutation.mutateAsync(deletingDept.id);
      showSuccess('Department Deleted', `${deletingDept.name} removed.`);
      setDeletingDept(null);
    } catch (error) {
      const message =
        error instanceof ApiError ? error.message : 'Unable to delete department.';
      setDeleteError(message);
      showError('Delete Failed', message);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 sm:p-6 bg-card border border-border/80 rounded-2xl shadow-neu">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-sans font-extrabold text-foreground tracking-tight">
              Departments
            </h1>
            <Badge variant="brand">
              {pagination?.total ?? departments.length} Departments
            </Badge>
          </div>
          <p className="text-xs sm:text-sm text-muted-foreground mt-1">
            Organize workforce units, assign department leads, and track project allocation.
          </p>
        </div>

        {isAdmin && (
          <Button variant="primary" onClick={openCreateModal} className="shrink-0">
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>New Department</span>
          </Button>
        )}
      </div>

      {/* Search Card */}
      <Card className="p-4">
        <div className="relative max-w-md">
          <Search
            className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="text"
            aria-label="Search departments"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            placeholder="Search departments by name or code..."
            className="w-full bg-background border border-border rounded-xl pl-9 pr-4 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary shadow-neu-inset"
          />
        </div>
      </Card>

      {/* Content */}
      {departmentsQuery.isLoading ? (
        <LoadingIndicator label="Loading departments..." />
      ) : departmentsQuery.isError ? (
        <AlertBanner
          variant="error"
          title="Unable to load departments"
          message={
            departmentsQuery.error instanceof Error
              ? departmentsQuery.error.message
              : 'Failed to retrieve departments.'
          }
        >
          <Button variant="outline" size="sm" onClick={() => void departmentsQuery.refetch()}>
            Retry
          </Button>
        </AlertBanner>
      ) : departments.length === 0 ? (
        <Card className="p-8 text-center">
          <p className="text-sm font-semibold text-foreground">No departments created yet</p>
          <p className="text-xs text-muted-foreground mt-1">
            Create an organizational department to group members and projects.
          </p>
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {departments.map((dept) => (
              <Card key={dept.id} className="flex flex-col justify-between">
                <div>
                  <CardHeader>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                          <Building2 className="w-5 h-5" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                          <CardTitle className="truncate">{dept.name}</CardTitle>
                          <CardDescription>
                            {dept.code ? `Code: ${dept.code}` : 'No short code'}
                          </CardDescription>
                        </div>
                      </div>
                      <Badge variant="emerald">{dept._count.users} users</Badge>
                    </div>
                  </CardHeader>

                  <CardContent className="space-y-3">
                    <div className="flex items-center justify-between text-xs py-2.5 border-y border-border/70">
                      <span className="text-muted-foreground flex items-center gap-2">
                        <Users className="w-4 h-4" aria-hidden="true" /> Assigned Members
                      </span>
                      <span className="font-bold text-foreground">{dept._count.users}</span>
                    </div>

                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground flex items-center gap-2">
                        <FolderKanban className="w-4 h-4" aria-hidden="true" /> Active Projects
                      </span>
                      <span className="font-bold text-foreground">{dept._count.projects}</span>
                    </div>

                    <div className="pt-2 space-y-1.5">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        Department Lead
                      </p>
                      {dept.manager ? (
                        <div className="flex items-center gap-2 text-xs text-foreground">
                          <span className="w-7 h-7 rounded-lg bg-secondary flex items-center justify-center font-bold text-primary text-[10px]">
                            {dept.manager.firstName[0]}
                            {dept.manager.lastName[0]}
                          </span>
                          <span className="font-semibold truncate">
                            {dept.manager.firstName} {dept.manager.lastName}
                          </span>
                        </div>
                      ) : (
                        <p className="text-xs text-muted-foreground">No lead assigned</p>
                      )}
                    </div>
                  </CardContent>
                </div>

                {isAdmin && (
                  <div className="mt-4 pt-3 border-t border-border/60 flex items-center justify-end gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => openEditModal(dept)}
                      aria-label={`Edit ${dept.name}`}
                    >
                      <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                      Edit
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => {
                        setDeleteError(null);
                        setDeletingDept(dept);
                      }}
                      aria-label={`Delete ${dept.name}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Delete
                    </Button>
                  </div>
                )}
              </Card>
            ))}
          </div>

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

      {/* Create / Edit Modal */}
      <Modal
        isOpen={modalMode !== null}
        onClose={() => setModalMode(null)}
        title={modalMode === 'edit' ? 'Edit Department' : 'Create Department'}
        subtitle="Departments group users, projects, and workflows inside your organization."
        icon={<Building2 className="w-4 h-4" aria-hidden="true" />}
      >
        <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {apiError && <AlertBanner variant="error" message={apiError} />}

          <Input
            id="dept-name"
            label="Department Name"
            required
            placeholder="e.g. Field Engineering"
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={formErrors.name}
          />

          <Input
            id="dept-code"
            label="Department Code (Optional)"
            placeholder="e.g. ENG"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            error={formErrors.code}
          />

          <div className="space-y-1.5">
            <label
              htmlFor="dept-manager"
              className="block font-sratome font-bold uppercase tracking-wider text-muted-foreground text-[11px]"
            >
              Department Lead (Optional)
            </label>
            <select
              id="dept-manager"
              value={managerId}
              onChange={(e) => setManagerId(e.target.value)}
              className="w-full bg-background border border-border rounded-xl px-3 py-2.5 text-xs text-foreground focus:outline-none focus:border-primary"
            >
              <option value="">No lead assigned</option>
              {assignableUsers.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.firstName} {member.lastName} ({member.role})
                </option>
              ))}
            </select>
            <FormError message={formErrors.managerId} />
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setModalMode(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              isLoading={createMutation.isPending || updateMutation.isPending}
            >
              {modalMode === 'edit' ? 'Save Department' : 'Create Department'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        isOpen={Boolean(deletingDept)}
        onClose={() => setDeletingDept(null)}
        title="Delete Department"
        subtitle={deletingDept?.name}
        icon={<Trash2 className="w-4 h-4" aria-hidden="true" />}
      >
        <div className="space-y-4 text-xs text-muted-foreground">
          {deleteError && <AlertBanner variant="error" message={deleteError} />}
          <p>
            Are you sure you want to delete <strong className="text-foreground">{deletingDept?.name}</strong>?
            Assigned users and projects will retain their records with an unassigned department unless database rules
            prevent removal.
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setDeletingDept(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              isLoading={deleteMutation.isPending}
              onClick={() => void handleDeleteConfirm()}
            >
              Confirm Delete
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export default DepartmentsPage;
