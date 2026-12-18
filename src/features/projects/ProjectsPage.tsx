import {
  Briefcase,
  Calendar,
  Edit3,
  Eye,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { AlertBanner, FormError } from '../../components/ui/FormError';
import { Input } from '../../components/ui/Input';
import { LoadingIndicator } from '../../components/ui/LoadingIndicator';
import { Modal } from '../../components/ui/Modal';
import { useToast } from '../../components/ui/useToast';
import { ApiError } from '../../lib/apiClient';
import type { ProjectStatus, ProjectSummary } from '../../types/workforce';
import { useAuth } from '../auth/useAuth';
import {
  formatProjectStatusLabel,
  formatShortDate,
  getStatusBadgeVariant,
} from '../dashboard/utils/formatters';
import { useDepartmentsList } from '../departments/useDepartments';
import { useUsersList } from '../users/useUsers';
import { PROJECT_STATUS_VALUES, projectFormSchema } from './projectsSchemas';
import { useProjectMutations, useProjectsList } from './useProjects';

function toDateInputValue(iso: string | null | undefined): string {
  if (!iso) return '';
  return iso.slice(0, 10);
}

export function ProjectsPage() {
  const { user } = useAuth();
  const { showSuccess, showError } = useToast();
  const canManageProjects = user?.role === 'ADMIN' || user?.role === 'MANAGER';

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | ProjectStatus>('ALL');
  const [departmentFilter, setDepartmentFilter] = useState('ALL');
  const [page, setPage] = useState(1);

  const projectsQuery = useProjectsList({
    page,
    limit: 20,
    status: statusFilter === 'ALL' ? undefined : statusFilter,
    departmentId: departmentFilter === 'ALL' ? undefined : departmentFilter,
    search: search.trim() || undefined,
  });
  const departmentsQuery = useDepartmentsList({ page: 1, limit: 100 });
  // Only ADMIN/MANAGER can access GET /users on the backend.
  const activeUsersQuery = useUsersList({ page: 1, limit: 100, isActive: 'true' });
  const { createMutation, updateMutation, deleteMutation } = useProjectMutations();

  const [modalMode, setModalMode] = useState<'create' | 'edit' | null>(null);
  const [editingProject, setEditingProject] = useState<ProjectSummary | null>(null);
  const [viewingProject, setViewingProject] = useState<ProjectSummary | null>(null);
  const [deletingProject, setDeletingProject] = useState<ProjectSummary | null>(null);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [managerId, setManagerId] = useState('');
  const [status, setStatus] = useState<ProjectStatus>('PLANNING');
  const [startDate, setStartDate] = useState('');
  const [deadline, setDeadline] = useState('');
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [apiError, setApiError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const projects = projectsQuery.data?.items ?? [];
  const pagination = projectsQuery.data?.pagination;
  const departments = departmentsQuery.data?.items ?? [];
  const managers = activeUsersQuery.data?.items ?? [];

  const openCreateModal = () => {
    setModalMode('create');
    setEditingProject(null);
    setName('');
    setDescription('');
    setDepartmentId('');
    setManagerId('');
    setStatus('PLANNING');
    setStartDate('');
    setDeadline('');
    setFormErrors({});
    setApiError(null);
  };

  const openEditModal = (project: ProjectSummary) => {
    setModalMode('edit');
    setEditingProject(project);
    setName(project.name);
    setDescription(project.description ?? '');
    setDepartmentId(project.departmentId ?? '');
    setManagerId(project.managerId ?? '');
    setStatus(project.status);
    setStartDate(toDateInputValue(project.startDate));
    setDeadline(toDateInputValue(project.deadline));
    setFormErrors({});
    setApiError(null);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormErrors({});
    setApiError(null);

    const parsed = projectFormSchema.safeParse({
      name,
      description,
      departmentId,
      managerId,
      status,
      startDate,
      deadline,
    });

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
      description: parsed.data.description ? parsed.data.description : null,
      departmentId: parsed.data.departmentId ? parsed.data.departmentId : null,
      managerId: parsed.data.managerId ? parsed.data.managerId : null,
      status: parsed.data.status,
      startDate: parsed.data.startDate ? new Date(parsed.data.startDate).toISOString() : null,
      deadline: parsed.data.deadline ? new Date(parsed.data.deadline).toISOString() : null,
    };

    try {
      if (modalMode === 'edit' && editingProject) {
        await updateMutation.mutateAsync({ id: editingProject.id, payload });
        showSuccess('Project Updated', `${payload.name} updated.`);
      } else {
        await createMutation.mutateAsync(payload);
        showSuccess('Project Created', `${payload.name} added to portfolio.`);
      }
      setModalMode(null);
      setEditingProject(null);
    } catch (error) {
      setApiError(error instanceof ApiError ? error.message : 'Unable to save project.');
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deletingProject) return;
    setDeleteError(null);
    try {
      await deleteMutation.mutateAsync(deletingProject.id);
      showSuccess('Project Deleted', `${deletingProject.name} removed.`);
      setDeletingProject(null);
    } catch (error) {
      const message = error instanceof ApiError ? error.message : 'Unable to delete project.';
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
              Enterprise Projects
            </h1>
            <Badge variant="brand">{pagination?.total ?? projects.length} Projects</Badge>
          </div>
          <p className="text-xs sm:text-sm text-muted-foreground mt-1">
            Track portfolio delivery, milestone deadlines, department alignment, and project owners.
          </p>
        </div>

        {canManageProjects && (
          <Button variant="primary" onClick={openCreateModal} className="shrink-0">
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>New Project</span>
          </Button>
        )}
      </div>

      {/* Filters */}
      <Card className="p-4 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search
              className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="text"
              aria-label="Search projects"
              placeholder="Search projects..."
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
              className="w-full bg-background border border-border rounded-xl pl-9 pr-4 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary shadow-neu-inset"
            />
          </div>

          <select
            aria-label="Filter projects by department"
            value={departmentFilter}
            onChange={(event) => {
              setDepartmentFilter(event.target.value);
              setPage(1);
            }}
            className="w-full md:w-56 bg-background border border-border rounded-xl px-3 py-2 text-xs text-foreground focus:outline-none focus:border-primary"
          >
            <option value="ALL">All Departments</option>
            {departments.map((dept) => (
              <option key={dept.id} value={dept.id}>
                {dept.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-muted-foreground font-semibold">Status:</span>
          {(['ALL', ...PROJECT_STATUS_VALUES] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => {
                setStatusFilter(st);
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-xl font-semibold transition-all cursor-pointer ${
                statusFilter === st
                  ? 'bg-primary text-white shadow-sm'
                  : 'bg-background text-muted-foreground border border-border hover:text-foreground'
              }`}
            >
              {st === 'ALL' ? 'All' : formatProjectStatusLabel(st)}
            </button>
          ))}
        </div>
      </Card>

      {/* Content */}
      {projectsQuery.isLoading ? (
        <LoadingIndicator label="Loading projects..." />
      ) : projectsQuery.isError ? (
        <AlertBanner
          variant="error"
          title="Unable to load projects"
          message={
            projectsQuery.error instanceof Error
              ? projectsQuery.error.message
              : 'Failed to retrieve projects.'
          }
        >
          <Button variant="outline" size="sm" onClick={() => void projectsQuery.refetch()}>
            Retry
          </Button>
        </AlertBanner>
      ) : projects.length === 0 ? (
        <Card className="p-8 text-center">
          <p className="text-sm font-semibold text-foreground">No matching projects found</p>
          <p className="text-xs text-muted-foreground mt-1">
            Adjust your filters or launch a new project when ready.
          </p>
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {projects.map((proj) => (
              <Card
                key={proj.id}
                className="hover:-translate-y-0.5 hover:shadow-neu-raised transition-all duration-200 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={getStatusBadgeVariant(proj.status)}>
                          {formatProjectStatusLabel(proj.status)}
                        </Badge>
                        <span className="text-xs text-muted-foreground font-semibold truncate">
                          {proj.department?.name ?? 'Organization-Wide'}
                        </span>
                      </div>
                      <h3 className="font-bold text-base text-foreground mt-2">{proj.name}</h3>
                      {proj.description && (
                        <p className="text-xs text-muted-foreground mt-1 line-clamp-2">
                          {proj.description}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="mt-4 pt-3 border-t border-border/60 grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <span className="text-muted-foreground block text-[11px]">Project Lead</span>
                      <span className="font-semibold text-foreground">
                        {proj.manager
                          ? `${proj.manager.firstName} ${proj.manager.lastName}`
                          : 'Unassigned'}
                      </span>
                    </div>
                    <div>
                      <span className="text-muted-foreground block text-[11px]">Deadline</span>
                      <span className="font-semibold text-foreground flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
                        {proj.deadline ? formatShortDate(proj.deadline) : 'Not set'}
                      </span>
                    </div>
                    <div>
                      <span className="text-muted-foreground block text-[11px]">Start Date</span>
                      <span className="font-semibold text-foreground">
                        {proj.startDate ? formatShortDate(proj.startDate) : 'Not set'}
                      </span>
                    </div>
                    <div>
                      <span className="text-muted-foreground block text-[11px]">Tasks Linked</span>
                      <span className="font-semibold text-primary">{proj._count.tasks} tasks</span>
                    </div>
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-border/60 flex flex-wrap items-center justify-between gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setViewingProject(proj)}
                  >
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                    View Details
                  </Button>

                  {canManageProjects && (
                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => openEditModal(proj)}
                        aria-label={`Edit ${proj.name}`}
                      >
                        <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                        Edit
                      </Button>
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={() => {
                          setDeleteError(null);
                          setDeletingProject(proj);
                        }}
                        aria-label={`Delete ${proj.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        Delete
                      </Button>
                    </div>
                  )}
                </div>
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

      {/* Create / Edit Project Modal */}
      <Modal
        isOpen={modalMode !== null}
        onClose={() => setModalMode(null)}
        title={modalMode === 'edit' ? 'Edit Project' : 'Create New Project'}
        subtitle="Dates validate deadline >= startDate on both client and backend."
        icon={<Briefcase className="w-4 h-4" aria-hidden="true" />}
      >
        <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {apiError && <AlertBanner variant="error" message={apiError} />}

          <Input
            id="project-name"
            label="Project Name"
            required
            placeholder="e.g. Substation Telemetry Rollout"
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={formErrors.name}
          />

          <div className="space-y-1.5">
            <label
              htmlFor="project-description"
              className="block font-sratome font-bold uppercase tracking-wider text-muted-foreground text-[11px]"
            >
              Description (Optional)
            </label>
            <textarea
              id="project-description"
              rows={3}
              placeholder="Objectives, deliverables, and scope..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full bg-background border border-border rounded-xl px-3.5 py-2.5 text-xs text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:border-primary"
            />
            <FormError message={formErrors.description} />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label
                htmlFor="project-status"
                className="block font-sratome font-bold uppercase tracking-wider text-muted-foreground text-[11px]"
              >
                Status
              </label>
              <select
                id="project-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as ProjectStatus)}
                className="w-full bg-background border border-border rounded-xl px-3 py-2.5 text-xs text-foreground focus:outline-none focus:border-primary"
              >
                {PROJECT_STATUS_VALUES.map((st) => (
                  <option key={st} value={st}>
                    {formatProjectStatusLabel(st)} ({st})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="project-department"
                className="block font-sratome font-bold uppercase tracking-wider text-muted-foreground text-[11px]"
              >
                Department (Optional)
              </label>
              <select
                id="project-department"
                value={departmentId}
                onChange={(e) => setDepartmentId(e.target.value)}
                className="w-full bg-background border border-border rounded-xl px-3 py-2.5 text-xs text-foreground focus:outline-none focus:border-primary"
              >
                <option value="">Organization-Wide</option>
                {departments.map((dept) => (
                  <option key={dept.id} value={dept.id}>
                    {dept.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="project-manager"
              className="block font-sratome font-bold uppercase tracking-wider text-muted-foreground text-[11px]"
            >
              Project Manager (Optional)
            </label>
            <select
              id="project-manager"
              value={managerId}
              onChange={(e) => setManagerId(e.target.value)}
              className="w-full bg-background border border-border rounded-xl px-3 py-2.5 text-xs text-foreground focus:outline-none focus:border-primary"
            >
              <option value="">Unassigned</option>
              {managers.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.firstName} {member.lastName} ({member.role})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              id="project-start-date"
              label="Start Date (Optional)"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              error={formErrors.startDate}
            />
            <Input
              id="project-deadline"
              label="Deadline (Optional)"
              type="date"
              value={deadline}
              onChange={(e) => setDeadline(e.target.value)}
              error={formErrors.deadline}
            />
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
              {modalMode === 'edit' ? 'Save Project' : 'Launch Project'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Details Modal */}
      <Modal
        isOpen={Boolean(viewingProject)}
        onClose={() => setViewingProject(null)}
        title={viewingProject?.name ?? 'Project Overview'}
        subtitle={
          viewingProject
            ? `${viewingProject.department?.name ?? 'Organization-Wide'} • ${formatProjectStatusLabel(
                viewingProject.status
              )}`
            : undefined
        }
        icon={<Briefcase className="w-4 h-4" aria-hidden="true" />}
      >
        {viewingProject && (
          <div className="space-y-4 text-xs">
            <p className="text-muted-foreground leading-relaxed">
              {viewingProject.description || 'No description provided for this project.'}
            </p>
            <div className="grid grid-cols-2 gap-3 bg-background p-3.5 rounded-2xl border border-border/60">
              <div>
                <span className="text-muted-foreground block">Manager</span>
                <span className="font-semibold text-foreground">
                  {viewingProject.manager
                    ? `${viewingProject.manager.firstName} ${viewingProject.manager.lastName}`
                    : 'Unassigned'}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block">Status</span>
                <span className="font-semibold text-foreground">
                  {formatProjectStatusLabel(viewingProject.status)}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block">Start Date</span>
                <span className="font-semibold text-foreground">
                  {viewingProject.startDate ? formatShortDate(viewingProject.startDate) : 'Not set'}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block">Deadline</span>
                <span className="font-semibold text-foreground">
                  {viewingProject.deadline ? formatShortDate(viewingProject.deadline) : 'Not set'}
                </span>
              </div>
            </div>
            <Button variant="primary" className="w-full" onClick={() => setViewingProject(null)}>
              Close Overview
            </Button>
          </div>
        )}
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        isOpen={Boolean(deletingProject)}
        onClose={() => setDeletingProject(null)}
        title="Delete Project"
        subtitle={deletingProject?.name}
        icon={<Trash2 className="w-4 h-4" aria-hidden="true" />}
      >
        <div className="space-y-4 text-xs text-muted-foreground">
          {deleteError && <AlertBanner variant="error" message={deleteError} />}
          <p>
            Confirm deleting <strong className="text-foreground">{deletingProject?.name}</strong>? Any
            tasks associated with this project will be disconnected or rejected if protected by
            database constraints.
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setDeletingProject(null)}>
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

export default ProjectsPage;
