import {
  ArrowDown,
  ArrowUp,
  Edit3,
  GitBranch,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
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
import type { WorkflowSummary } from '../../types/workforce';
import { useAuth } from '../auth/useAuth';
import { useDepartmentsList } from '../departments/useDepartments';
import { useWorkflowMutations, useWorkflowsList } from './useWorkflows';
import type { WorkflowStagePayload } from './workflowsApi';
import { workflowFormSchema } from './workflowsSchemas';

const DEFAULT_STAGES: WorkflowStagePayload[] = [
  {
    name: 'Backlog',
    orderIndex: 1,
    color: '#64748B',
    isInitial: true,
    isFinal: false,
    requiresApproval: false,
  },
  {
    name: 'In Progress',
    orderIndex: 2,
    color: '#176B6B',
    isInitial: false,
    isFinal: false,
    requiresApproval: false,
  },
  {
    name: 'Approval Review',
    orderIndex: 3,
    color: '#C88A2E',
    isInitial: false,
    isFinal: false,
    requiresApproval: true,
  },
  {
    name: 'Completed',
    orderIndex: 4,
    color: '#2E7D5E',
    isInitial: false,
    isFinal: true,
    requiresApproval: false,
  },
];

function normalizeStageOrder(stages: WorkflowStagePayload[]): WorkflowStagePayload[] {
  return stages.map((stage, index) => ({
    ...stage,
    orderIndex: index + 1,
  }));
}

export function WorkflowsPage() {
  const { user } = useAuth();
  const { showSuccess, showError } = useToast();
  const canManageWorkflows = user?.role === 'ADMIN' || user?.role === 'MANAGER';
  const isAdmin = user?.role === 'ADMIN';

  const [search, setSearch] = useState('');
  const [activeFilter, setActiveFilter] = useState<'ALL' | 'true' | 'false'>('ALL');
  const [departmentFilter, setDepartmentFilter] = useState('ALL');
  const [page, setPage] = useState(1);

  const workflowsQuery = useWorkflowsList({
    page,
    limit: 20,
    isActive: activeFilter === 'ALL' ? undefined : activeFilter,
    departmentId: departmentFilter === 'ALL' ? undefined : departmentFilter,
    search: search.trim() || undefined,
  });
  const departmentsQuery = useDepartmentsList({ page: 1, limit: 100 });
  const { createMutation, updateMutation, reorderMutation, deleteMutation } =
    useWorkflowMutations();

  const [modalMode, setModalMode] = useState<'create' | 'edit' | null>(null);
  const [editingWorkflow, setEditingWorkflow] = useState<WorkflowSummary | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [isTemplate, setIsTemplate] = useState(false);
  const [stages, setStages] = useState<WorkflowStagePayload[]>(DEFAULT_STAGES);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [apiError, setApiError] = useState<string | null>(null);

  const [deletingWorkflow, setDeletingWorkflow] = useState<WorkflowSummary | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const workflows = workflowsQuery.data?.items ?? [];
  const pagination = workflowsQuery.data?.pagination;
  const departments = departmentsQuery.data?.items ?? [];

  const openCreateModal = () => {
    setModalMode('create');
    setEditingWorkflow(null);
    setName('');
    setDescription('');
    setDepartmentId('');
    setIsActive(true);
    setIsTemplate(false);
    setStages(DEFAULT_STAGES.map((s) => ({ ...s })));
    setFormErrors({});
    setApiError(null);
  };

  const openEditModal = (workflow: WorkflowSummary) => {
    setModalMode('edit');
    setEditingWorkflow(workflow);
    setName(workflow.name);
    setDescription(workflow.description ?? '');
    setDepartmentId(workflow.departmentId ?? '');
    setIsActive(workflow.isActive);
    setIsTemplate(workflow.isTemplate);
    const ordered = [...workflow.stages]
      .sort((a, b) => a.orderIndex - b.orderIndex)
      .map((s, idx) => ({
        id: s.id,
        name: s.name,
        description: s.description,
        orderIndex: idx + 1,
        color: s.color || '#176B6B',
        isInitial: s.isInitial,
        isFinal: s.isFinal,
        requiresApproval: s.requiresApproval,
      }));
    setStages(ordered);
    setFormErrors({});
    setApiError(null);
  };

  const handleAddStage = () => {
    setStages((prev) =>
      normalizeStageOrder([
        ...prev,
        {
          name: '',
          orderIndex: prev.length + 1,
          color: '#176B6B',
          isInitial: false,
          isFinal: false,
          requiresApproval: false,
        },
      ])
    );
  };

  const handleRemoveStage = (index: number) => {
    setStages((prev) => normalizeStageOrder(prev.filter((_, idx) => idx !== index)));
  };

  const handleStageChange = (
    index: number,
    patch: Partial<WorkflowStagePayload>
  ) => {
    setStages((prev) =>
      prev.map((stage, idx) => {
        if (idx === index) {
          return { ...stage, ...patch };
        }
        // Only one stage can be marked isInitial.
        if (patch.isInitial === true) {
          return { ...stage, isInitial: false };
        }
        return stage;
      })
    );
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormErrors({});
    setApiError(null);

    const normalizedStages = normalizeStageOrder(stages);
    const parsed = workflowFormSchema.safeParse({
      name,
      description,
      departmentId,
      isActive,
      isTemplate,
      stages: normalizedStages,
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
      isActive: parsed.data.isActive,
      isTemplate: parsed.data.isTemplate,
      stages: parsed.data.stages,
    };

    try {
      if (modalMode === 'edit' && editingWorkflow) {
        await updateMutation.mutateAsync({ id: editingWorkflow.id, payload });
        showSuccess('Workflow Updated', `${payload.name} updated successfully.`);
      } else {
        await createMutation.mutateAsync(payload);
        showSuccess('Workflow Created', `${payload.name} is ready for tasks.`);
      }
      setModalMode(null);
      setEditingWorkflow(null);
    } catch (error) {
      setApiError(error instanceof ApiError ? error.message : 'Unable to save workflow.');
    }
  };

  const handleReorderStage = async (
    workflow: WorkflowSummary,
    fromIndex: number,
    direction: -1 | 1
  ) => {
    const ordered = [...workflow.stages].sort((a, b) => a.orderIndex - b.orderIndex);
    const targetIndex = fromIndex + direction;
    if (targetIndex < 0 || targetIndex >= ordered.length) return;

    const swapped = [...ordered];
    const [moved] = swapped.splice(fromIndex, 1);
    swapped.splice(targetIndex, 0, moved);
    const stageIds = swapped.map((s) => s.id);

    try {
      await reorderMutation.mutateAsync({ id: workflow.id, stageIds });
      showSuccess('Stages Reordered', `Updated stage sequence for ${workflow.name}.`);
    } catch (error) {
      const msg = error instanceof ApiError ? error.message : 'Unable to reorder workflow stages.';
      showError('Reorder Failed', msg);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deletingWorkflow) return;
    setDeleteError(null);
    try {
      const result = await deleteMutation.mutateAsync(deletingWorkflow.id);
      if (result.softDeactivated) {
        showSuccess(
          'Workflow Deactivated',
          `${deletingWorkflow.name} is referenced by existing tasks, so it was marked inactive.`
        );
      } else {
        showSuccess('Workflow Deleted', `${deletingWorkflow.name} permanently deleted.`);
      }
      setDeletingWorkflow(null);
    } catch (error) {
      const msg = error instanceof ApiError ? error.message : 'Unable to delete workflow.';
      setDeleteError(msg);
      showError('Delete Failed', msg);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 sm:p-6 bg-card border border-border/80 rounded-2xl shadow-neu">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-sans font-extrabold text-foreground tracking-tight">
              Workflows & Stage Pipelines
            </h1>
            <Badge variant="teal">Dynamic Engine</Badge>
            <Badge variant="brand">{pagination?.total ?? workflows.length} Workflows</Badge>
          </div>
          <p className="text-xs sm:text-sm text-muted-foreground mt-1">
            Configure ordered execution stages, initial entry states, and mandatory approval gates.
          </p>
        </div>

        {canManageWorkflows && (
          <Button variant="primary" onClick={openCreateModal} className="shrink-0">
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Create Workflow</span>
          </Button>
        )}
      </div>

      {/* Filters */}
      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-center">
          <div className="relative lg:col-span-2">
            <Search
              className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="text"
              aria-label="Search workflows"
              placeholder="Search workflows by name or description..."
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
              className="w-full bg-background border border-border rounded-xl pl-9 pr-4 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary shadow-neu-inset"
            />
          </div>

          <select
            aria-label="Filter workflows by department"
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
            aria-label="Filter workflows by status"
            value={activeFilter}
            onChange={(event) => {
              setActiveFilter(event.target.value as 'ALL' | 'true' | 'false');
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

      {/* Content */}
      {workflowsQuery.isLoading ? (
        <LoadingIndicator label="Loading workflows..." />
      ) : workflowsQuery.isError ? (
        <AlertBanner
          variant="error"
          title="Unable to load workflows"
          message={
            workflowsQuery.error instanceof Error
              ? workflowsQuery.error.message
              : 'Failed to retrieve workflows.'
          }
        >
          <Button variant="outline" size="sm" onClick={() => void workflowsQuery.refetch()}>
            Retry
          </Button>
        </AlertBanner>
      ) : workflows.length === 0 ? (
        <Card className="p-8 text-center">
          <p className="text-sm font-semibold text-foreground">No workflows configured yet</p>
          <p className="text-xs text-muted-foreground mt-1">
            Create a multi-stage workflow with optional approval gates before assigning tasks.
          </p>
        </Card>
      ) : (
        <>
          <div className="space-y-5">
            {workflows.map((wf) => {
              const orderedStages = [...wf.stages].sort((a, b) => a.orderIndex - b.orderIndex);
              return (
                <Card key={wf.id}>
                  <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <GitBranch className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                        <CardTitle>{wf.name}</CardTitle>
                        <Badge variant={wf.isActive ? 'emerald' : 'neutral'}>
                          {wf.isActive ? 'Active' : 'Inactive'}
                        </Badge>
                        {wf.isTemplate && <Badge variant="purple">Template</Badge>}
                        <Badge variant="brand">{wf._count.tasks} tasks</Badge>
                      </div>
                      <CardDescription>
                        {wf.department ? wf.department.name : 'Organization-Wide'}
                        {wf.description ? ` • ${wf.description}` : ''}
                      </CardDescription>
                    </div>

                    {canManageWorkflows && (
                      <div className="flex items-center gap-2 shrink-0">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => openEditModal(wf)}
                          aria-label={`Edit ${wf.name}`}
                        >
                          <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                          Edit
                        </Button>
                        {isAdmin && (
                          <Button
                            variant="danger"
                            size="sm"
                            onClick={() => {
                              setDeleteError(null);
                              setDeletingWorkflow(wf);
                            }}
                            aria-label={`Delete ${wf.name}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            Delete
                          </Button>
                        )}
                      </div>
                    )}
                  </CardHeader>

                  <CardContent>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      {orderedStages.map((stage, idx) => (
                        <div
                          key={stage.id}
                          className="p-3 bg-background border border-border/70 rounded-xl shadow-neu-sm flex flex-col justify-between gap-2"
                        >
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  className="w-2.5 h-2.5 rounded-full shrink-0"
                                  style={{ backgroundColor: stage.color || '#176B6B' }}
                                />
                                <span className="text-xs font-bold text-foreground truncate">
                                  {idx + 1}. {stage.name}
                                </span>
                              </div>
                              {canManageWorkflows && orderedStages.length > 1 && (
                                <div className="flex items-center gap-0.5 shrink-0">
                                  <button
                                    type="button"
                                    disabled={idx === 0 || reorderMutation.isPending}
                                    onClick={() => void handleReorderStage(wf, idx, -1)}
                                    aria-label={`Move ${stage.name} earlier`}
                                    className="p-1 rounded hover:bg-secondary disabled:opacity-30 cursor-pointer"
                                  >
                                    <ArrowUp className="w-3 h-3 text-muted-foreground" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={
                                      idx === orderedStages.length - 1 || reorderMutation.isPending
                                    }
                                    onClick={() => void handleReorderStage(wf, idx, 1)}
                                    aria-label={`Move ${stage.name} later`}
                                    className="p-1 rounded hover:bg-secondary disabled:opacity-30 cursor-pointer"
                                  >
                                    <ArrowDown className="w-3 h-3 text-muted-foreground" />
                                  </button>
                                </div>
                              )}
                            </div>

                            <div className="flex flex-wrap gap-1">
                              {stage.isInitial && <Badge variant="brand">Initial</Badge>}
                              {stage.requiresApproval && (
                                <Badge variant="warning">
                                  <ShieldCheck className="w-3 h-3 mr-1" aria-hidden="true" />
                                  Approval Gate
                                </Badge>
                              )}
                              {stage.isFinal && <Badge variant="success">Final</Badge>}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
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

      {/* Create / Edit Workflow Modal */}
      <Modal
        isOpen={modalMode !== null}
        onClose={() => setModalMode(null)}
        title={modalMode === 'edit' ? 'Edit Workflow Pipeline' : 'Create Process Workflow'}
        subtitle="Configure ordered stages, approval gates, and single initial entry stage."
        icon={<GitBranch className="w-4 h-4" aria-hidden="true" />}
        maxWidthClassName="max-w-2xl"
      >
        <form
          noValidate
          onSubmit={(e) => void handleSubmit(e)}
          className="space-y-4 max-h-[75vh] overflow-y-auto pr-1"
        >
          {apiError && <AlertBanner variant="error" message={apiError} />}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              id="workflow-name"
              label="Workflow Name"
              required
              placeholder="e.g. Field Maintenance Release"
              value={name}
              onChange={(e) => setName(e.target.value)}
              error={formErrors.name}
            />

            <div className="space-y-1.5">
              <label
                htmlFor="workflow-department"
                className="block font-sratome font-bold uppercase tracking-wider text-muted-foreground text-[11px]"
              >
                Department (Optional)
              </label>
              <select
                id="workflow-department"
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

          <Input
            id="workflow-description"
            label="Description (Optional)"
            placeholder="Operational purpose and approval policy..."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            error={formErrors.description}
          />

          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="rounded border-border text-primary"
              />
              <span className="font-semibold text-foreground">Active workflow</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={isTemplate}
                onChange={(e) => setIsTemplate(e.target.checked)}
                className="rounded border-border text-primary"
              />
              <span className="font-semibold text-foreground">Save as reusable template</span>
            </label>
          </div>

          <div className="space-y-2.5 pt-2 border-t border-border/60">
            <div className="flex items-center justify-between">
              <span className="font-sratome font-bold uppercase tracking-wider text-muted-foreground text-[11px]">
                Workflow Stages ({stages.length})
              </span>
              <Button type="button" variant="outline" size="sm" onClick={handleAddStage}>
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Add Stage
              </Button>
            </div>

            <FormError message={formErrors.stages} />

            <div className="space-y-2.5">
              {stages.map((stage, idx) => (
                <div
                  key={stage.id ?? `new-stage-${idx}`}
                  className="p-3 bg-background border border-border/80 rounded-xl space-y-2.5 text-xs"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                    <span className="font-bold text-muted-foreground shrink-0">#{idx + 1}</span>
                    <input
                      type="text"
                      aria-label={`Stage ${idx + 1} name`}
                      placeholder="Stage name"
                      value={stage.name}
                      onChange={(e) => handleStageChange(idx, { name: e.target.value })}
                      className="flex-1 bg-card border border-border rounded-lg px-3 py-1.5 text-xs text-foreground focus:outline-none focus:border-primary"
                    />
                    <input
                      type="text"
                      aria-label={`Stage ${idx + 1} color`}
                      placeholder="#176B6B"
                      value={stage.color}
                      onChange={(e) => handleStageChange(idx, { color: e.target.value })}
                      className="w-24 bg-card border border-border rounded-lg px-2.5 py-1.5 text-xs font-mono text-foreground focus:outline-none focus:border-primary"
                    />
                    {stages.length > 1 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => handleRemoveStage(idx)}
                        aria-label={`Remove stage ${idx + 1}`}
                      >
                        <Trash2 className="w-3.5 h-3.5 text-[#C25B4E]" />
                      </Button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-4 text-[11px]">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={stage.isInitial}
                        onChange={(e) => handleStageChange(idx, { isInitial: e.target.checked })}
                      />
                      <span>Initial Stage</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={stage.requiresApproval}
                        onChange={(e) =>
                          handleStageChange(idx, { requiresApproval: e.target.checked })
                        }
                      />
                      <span>Requires Approval</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={stage.isFinal}
                        onChange={(e) => handleStageChange(idx, { isFinal: e.target.checked })}
                      />
                      <span>Final Stage</span>
                    </label>
                  </div>
                </div>
              ))}
            </div>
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
              {modalMode === 'edit' ? 'Save Workflow' : 'Create Workflow'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation Modal (ADMIN only) */}
      <Modal
        isOpen={Boolean(deletingWorkflow)}
        onClose={() => setDeletingWorkflow(null)}
        title="Delete Workflow"
        subtitle={deletingWorkflow?.name}
        icon={<Trash2 className="w-4 h-4" aria-hidden="true" />}
      >
        <div className="space-y-4 text-xs text-muted-foreground">
          {deleteError && <AlertBanner variant="error" message={deleteError} />}
          {deletingWorkflow && deletingWorkflow._count.tasks > 0 ? (
            <p>
              <strong className="text-foreground">{deletingWorkflow.name}</strong> is currently used
              by <strong className="text-foreground">{deletingWorkflow._count.tasks}</strong> tasks.
              Confirming will safely mark this workflow inactive instead of hard-deleting it.
            </p>
          ) : (
            <p>
              Are you sure you want to permanently delete{' '}
              <strong className="text-foreground">{deletingWorkflow?.name}</strong>?
            </p>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setDeletingWorkflow(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              isLoading={deleteMutation.isPending}
              onClick={() => void handleDeleteConfirm()}
            >
              {deletingWorkflow && deletingWorkflow._count.tasks > 0
                ? 'Deactivate Workflow'
                : 'Confirm Delete'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export default WorkflowsPage;
