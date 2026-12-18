import {
  CheckSquare,
  Edit3,
  Eye,
  Paperclip,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardContent } from '../../components/ui/Card';
import { AlertBanner, FormError } from '../../components/ui/FormError';
import { Input } from '../../components/ui/Input';
import { LoadingIndicator } from '../../components/ui/LoadingIndicator';
import { Modal } from '../../components/ui/Modal';
import { useToast } from '../../components/ui/useToast';
import { ApiError } from '../../lib/apiClient';
import type { TaskDetail, TaskPriority, TaskStatus, TaskSummary } from '../../types/workforce';
import { useAuth } from '../auth/useAuth';
import { formatShortDate, getStatusBadgeVariant } from '../dashboard/utils/formatters';
import { useProjectsList } from '../projects/useProjects';
import { useUsersList } from '../users/useUsers';
import { useWorkflowsList } from '../workflows/useWorkflows';
import { TaskDetailModal } from './components/TaskDetailModal';
import { tasksApi } from './tasksApi';
import {
  EMPLOYEE_EDIT_STATUS_VALUES,
  TASK_PRIORITY_VALUES,
  TASK_STATUS_VALUES,
  taskCreateSchema,
  taskEditSchema,
} from './tasksSchemas';
import { useTaskMutations, useTasksList } from './useTasks';

function toDateInputValue(iso: string | null | undefined): string {
  if (!iso) return '';
  return iso.slice(0, 10);
}

export function TasksPage() {
  const { user } = useAuth();
  const { showSuccess, showError } = useToast();
  const isManagerOrAdmin = user?.role === 'ADMIN' || user?.role === 'MANAGER';
  const isEmployee = user?.role === 'EMPLOYEE';

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | TaskStatus>('ALL');
  const [priorityFilter, setPriorityFilter] = useState<'ALL' | TaskPriority>('ALL');
  const [projectFilter, setProjectFilter] = useState('ALL');
  const [assigneeFilter, setAssigneeFilter] = useState('ALL');
  const [page, setPage] = useState(1);

  const tasksQuery = useTasksList({
    page,
    limit: 20,
    status: statusFilter === 'ALL' ? undefined : statusFilter,
    priority: priorityFilter === 'ALL' ? undefined : priorityFilter,
    projectId: projectFilter === 'ALL' ? undefined : projectFilter,
    assigneeId: assigneeFilter === 'ALL' ? undefined : assigneeFilter,
    search: search.trim() || undefined,
  });

  const projectsQuery = useProjectsList({ page: 1, limit: 100 });
  const workflowsQuery = useWorkflowsList({ page: 1, limit: 100, isActive: 'true' });
  // Only ADMIN/MANAGER can access GET /users
  const usersQuery = useUsersList({ page: 1, limit: 100, isActive: 'true' });
  const { createMutation, updateMutation, deleteMutation } = useTaskMutations();

  // Detail modal
  const [detailTaskId, setDetailTaskId] = useState<string | null>(null);

  // Create modal state
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createTitle, setCreateTitle] = useState('');
  const [createDescription, setCreateDescription] = useState('');
  const [createProjectId, setCreateProjectId] = useState('');
  const [createWorkflowId, setCreateWorkflowId] = useState('');
  const [createStageId, setCreateStageId] = useState('');
  const [createAssigneeId, setCreateAssigneeId] = useState('');
  const [createPriority, setCreatePriority] = useState<TaskPriority>('MEDIUM');
  const [createStatus, setCreateStatus] = useState<TaskStatus>('TODO');
  const [createDueDate, setCreateDueDate] = useState('');
  const [createEstimatedHours, setCreateEstimatedHours] = useState('');
  const [createTags, setCreateTags] = useState('');
  const [createErrors, setCreateErrors] = useState<Record<string, string>>({});
  const [createApiError, setCreateApiError] = useState<string | null>(null);

  // Edit modal state (with optimistic concurrency version + conflict detection)
  const [editingTask, setEditingTask] = useState<TaskSummary | TaskDetail | null>(null);
  const [editVersion, setEditVersion] = useState(1);
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editProjectId, setEditProjectId] = useState('');
  const [editStageId, setEditStageId] = useState('');
  const [editAssigneeId, setEditAssigneeId] = useState('');
  const [editPriority, setEditPriority] = useState<TaskPriority>('MEDIUM');
  const [editStatus, setEditStatus] = useState<TaskStatus>('TODO');
  const [editDueDate, setEditDueDate] = useState('');
  const [editEstimatedHours, setEditEstimatedHours] = useState('');
  const [editActualHours, setEditActualHours] = useState('');
  const [editTags, setEditTags] = useState('');
  const [editErrors, setEditErrors] = useState<Record<string, string>>({});
  const [editApiError, setEditApiError] = useState<string | null>(null);
  const [hasVersionConflict, setHasVersionConflict] = useState(false);
  const [isReloadingLatest, setIsReloadingLatest] = useState(false);

  // Delete modal
  const [deletingTask, setDeletingTask] = useState<TaskSummary | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const tasks = tasksQuery.data?.items ?? [];
  const pagination = tasksQuery.data?.pagination;
  const projects = projectsQuery.data?.items ?? [];
  const workflows = useMemo(
    () => workflowsQuery.data?.items ?? [],
    [workflowsQuery.data?.items]
  );
  const members = usersQuery.data?.items ?? [];

  const selectedCreateWorkflow = useMemo(
    () => workflows.find((w) => w.id === createWorkflowId) ?? null,
    [workflows, createWorkflowId]
  );

  const editWorkflowStages = useMemo(() => {
    if (!editingTask) return [];
    const matchingWorkflow = workflows.find((w) => w.id === editingTask.workflowId);
    if (matchingWorkflow) {
      return [...matchingWorkflow.stages].sort((a, b) => a.orderIndex - b.orderIndex);
    }
    if ('workflow' in editingTask && editingTask.workflow?.stages) {
      return [...editingTask.workflow.stages].sort((a, b) => a.orderIndex - b.orderIndex);
    }
    return [];
  }, [editingTask, workflows]);

  const populateEditForm = (task: TaskSummary | TaskDetail) => {
    setEditingTask(task);
    setEditVersion(task.version);
    setEditTitle(task.title);
    setEditDescription(task.description ?? '');
    setEditProjectId(task.projectId ?? '');
    setEditStageId(task.currentStageId ?? '');
    setEditAssigneeId(task.assigneeId ?? '');
    setEditPriority(task.priority);
    setEditStatus(task.status);
    setEditDueDate(toDateInputValue(task.dueDate));
    setEditEstimatedHours(task.estimatedHours !== null ? String(task.estimatedHours) : '');
    setEditActualHours(task.actualHours !== null ? String(task.actualHours) : '');
    setEditTags(task.tags ?? '');
    setEditErrors({});
    setEditApiError(null);
    setHasVersionConflict(false);
  };

  const openCreateModal = () => {
    const firstWorkflow = workflows[0];
    setCreateTitle('');
    setCreateDescription('');
    setCreateProjectId('');
    setCreateWorkflowId(firstWorkflow?.id ?? '');
    setCreateStageId('');
    setCreateAssigneeId('');
    setCreatePriority('MEDIUM');
    setCreateStatus('TODO');
    setCreateDueDate('');
    setCreateEstimatedHours('');
    setCreateTags('');
    setCreateErrors({});
    setCreateApiError(null);
    setIsCreateOpen(true);
  };

  const handleReloadLatestForEdit = async () => {
    if (!editingTask) return;
    setIsReloadingLatest(true);
    try {
      const res = await tasksApi.getById(editingTask.id);
      populateEditForm(res.task);
      showSuccess('Task Reloaded', `Loaded latest server state (version v${res.task.version}).`);
    } catch (error) {
      setEditApiError(
        error instanceof ApiError ? error.message : 'Unable to reload latest task state.'
      );
    } finally {
      setIsReloadingLatest(false);
    }
  };

  const handleCreateSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setCreateErrors({});
    setCreateApiError(null);

    const parsed = taskCreateSchema.safeParse({
      title: createTitle,
      description: createDescription,
      projectId: createProjectId,
      workflowId: createWorkflowId,
      currentStageId: isManagerOrAdmin ? createStageId : undefined,
      assigneeId: isManagerOrAdmin ? createAssigneeId : undefined,
      priority: isManagerOrAdmin ? createPriority : 'MEDIUM',
      status: createStatus,
      dueDate: createDueDate,
      estimatedHours: createEstimatedHours,
      tags: createTags,
    });

    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!nextErrors[key]) nextErrors[key] = issue.message;
      }
      setCreateErrors(nextErrors);
      return;
    }

    try {
      await createMutation.mutateAsync({
        title: parsed.data.title,
        description: parsed.data.description ? parsed.data.description : null,
        projectId: parsed.data.projectId ? parsed.data.projectId : null,
        workflowId: parsed.data.workflowId,
        ...(isManagerOrAdmin && parsed.data.currentStageId
          ? { currentStageId: parsed.data.currentStageId }
          : {}),
        ...(isManagerOrAdmin
          ? {
              assigneeId: parsed.data.assigneeId ? parsed.data.assigneeId : null,
              priority: parsed.data.priority,
            }
          : {}),
        status: parsed.data.status,
        dueDate: parsed.data.dueDate ? new Date(parsed.data.dueDate).toISOString() : null,
        estimatedHours: parsed.data.estimatedHours ? Number(parsed.data.estimatedHours) : null,
        tags: parsed.data.tags ? parsed.data.tags : null,
      });
      setIsCreateOpen(false);
      showSuccess('Task Created', `"${parsed.data.title}" created successfully.`);
    } catch (error) {
      setCreateApiError(error instanceof ApiError ? error.message : 'Unable to create task.');
    }
  };

  const handleEditSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!editingTask) return;
    setEditErrors({});
    setEditApiError(null);
    setHasVersionConflict(false);

    const parsed = taskEditSchema.safeParse({
      title: editTitle,
      description: editDescription,
      projectId: editProjectId,
      currentStageId: isManagerOrAdmin ? editStageId : undefined,
      assigneeId: isManagerOrAdmin ? editAssigneeId : undefined,
      priority: isManagerOrAdmin ? editPriority : editingTask.priority,
      status: editStatus,
      dueDate: editDueDate,
      estimatedHours: editEstimatedHours,
      actualHours: editActualHours,
      tags: editTags,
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
      // Strictly omit forbidden fields for EMPLOYEE rather than sending client-side privilege escalations.
      await updateMutation.mutateAsync({
        id: editingTask.id,
        payload: {
          version: editVersion,
          title: parsed.data.title,
          description: parsed.data.description ? parsed.data.description : null,
          projectId: parsed.data.projectId ? parsed.data.projectId : null,
          status: parsed.data.status,
          dueDate: parsed.data.dueDate ? new Date(parsed.data.dueDate).toISOString() : null,
          estimatedHours: parsed.data.estimatedHours ? Number(parsed.data.estimatedHours) : null,
          actualHours: parsed.data.actualHours ? Number(parsed.data.actualHours) : null,
          tags: parsed.data.tags ? parsed.data.tags : null,
          ...(isManagerOrAdmin
            ? {
                ...(parsed.data.currentStageId ? { currentStageId: parsed.data.currentStageId } : {}),
                assigneeId: parsed.data.assigneeId ? parsed.data.assigneeId : null,
                priority: parsed.data.priority,
              }
            : {}),
        },
      });
      setEditingTask(null);
      showSuccess('Task Updated', `"${parsed.data.title}" saved.`);
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.statusCode === 409) {
          setHasVersionConflict(true);
        }
        setEditApiError(error.message);
      } else {
        setEditApiError('Unable to save task updates.');
      }
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deletingTask) return;
    setDeleteError(null);
    try {
      await deleteMutation.mutateAsync(deletingTask.id);
      if (detailTaskId === deletingTask.id) {
        setDetailTaskId(null);
      }
      showSuccess('Task Deleted', `"${deletingTask.title}" deleted.`);
      setDeletingTask(null);
    } catch (error) {
      const msg = error instanceof ApiError ? error.message : 'Unable to delete task.';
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
              {isEmployee ? 'My Tasks & Execution' : 'Tasks & Operational Backlog'}
            </h1>
            <Badge variant="brand">
              <CheckSquare className="w-3.5 h-3.5 mr-1" aria-hidden="true" />
              {pagination?.total ?? tasks.length} Tasks
            </Badge>
          </div>
          <p className="text-xs sm:text-sm text-muted-foreground mt-1">
            {isEmployee
              ? 'Tasks assigned to or created by you. Workflow stage, priority, and assignments are managed by leads.'
              : 'Create, assign, filter, and track task progression with optimistic locking and private attachments.'}
          </p>
        </div>

        <Button variant="primary" onClick={openCreateModal} className="shrink-0">
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>New Task</span>
        </Button>
      </div>

      {/* Filters */}
      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-center">
          <div className="relative lg:col-span-2">
            <Search
              className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="text"
              aria-label="Search tasks"
              placeholder="Search task titles and descriptions..."
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
              className="w-full bg-background border border-border rounded-xl pl-9 pr-4 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary shadow-neu-inset"
            />
          </div>

          <select
            aria-label="Filter tasks by status"
            value={statusFilter}
            onChange={(event) => {
              setStatusFilter(event.target.value as 'ALL' | TaskStatus);
              setPage(1);
            }}
            className="w-full bg-background border border-border rounded-xl px-3 py-2 text-xs text-foreground focus:outline-none focus:border-primary"
          >
            <option value="ALL">All Statuses</option>
            {TASK_STATUS_VALUES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter tasks by priority"
            value={priorityFilter}
            onChange={(event) => {
              setPriorityFilter(event.target.value as 'ALL' | TaskPriority);
              setPage(1);
            }}
            className="w-full bg-background border border-border rounded-xl px-3 py-2 text-xs text-foreground focus:outline-none focus:border-primary"
          >
            <option value="ALL">All Priorities</option>
            {TASK_PRIORITY_VALUES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter tasks by project"
            value={projectFilter}
            onChange={(event) => {
              setProjectFilter(event.target.value);
              setPage(1);
            }}
            className="w-full bg-background border border-border rounded-xl px-3 py-2 text-xs text-foreground focus:outline-none focus:border-primary"
          >
            <option value="ALL">All Projects</option>
            {projects.map((proj) => (
              <option key={proj.id} value={proj.id}>
                {proj.name}
              </option>
            ))}
          </select>
        </div>

        {isManagerOrAdmin && members.length > 0 && (
          <div className="mt-3 pt-3 border-t border-border/60 flex items-center gap-3 text-xs">
            <label htmlFor="task-assignee-filter" className="text-muted-foreground font-semibold">
              Assignee:
            </label>
            <select
              id="task-assignee-filter"
              value={assigneeFilter}
              onChange={(event) => {
                setAssigneeFilter(event.target.value);
                setPage(1);
              }}
              className="bg-background border border-border rounded-xl px-3 py-1.5 text-xs text-foreground focus:outline-none focus:border-primary"
            >
              <option value="ALL">All Members</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.firstName} {m.lastName}
                </option>
              ))}
            </select>
          </div>
        )}
      </Card>

      {/* Main Content */}
      {tasksQuery.isLoading ? (
        <LoadingIndicator label="Loading tasks..." />
      ) : tasksQuery.isError ? (
        <AlertBanner
          variant="error"
          title="Unable to load tasks"
          message={
            tasksQuery.error instanceof Error
              ? tasksQuery.error.message
              : 'Failed to retrieve tasks.'
          }
        >
          <Button variant="outline" size="sm" onClick={() => void tasksQuery.refetch()}>
            Retry
          </Button>
        </AlertBanner>
      ) : tasks.length === 0 ? (
        <Card className="p-8 text-center">
          <p className="text-sm font-semibold text-foreground">No matching tasks found</p>
          <p className="text-xs text-muted-foreground mt-1">
            Create a new task or adjust your filters.
          </p>
        </Card>
      ) : (
        <>
          {/* Mobile Cards (< md) */}
          <div className="grid grid-cols-1 gap-3 md:hidden">
            {tasks.map((task) => (
              <Card key={task.id} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant={getStatusBadgeVariant(task.priority)}>{task.priority}</Badge>
                      <Badge variant={getStatusBadgeVariant(task.status)}>{task.status}</Badge>
                    </div>
                    <h3 className="font-bold text-sm text-foreground mt-1.5">{task.title}</h3>
                    <p className="text-[11px] text-muted-foreground">
                      {task.currentStage?.name ?? 'Default Stage'} • Due{' '}
                      {task.dueDate ? formatShortDate(task.dueDate) : 'No due date'}
                    </p>
                  </div>
                </div>

                <div className="pt-2 border-t border-border/60 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-[11px] text-muted-foreground">
                    {task.assignee
                      ? `${task.assignee.firstName} ${task.assignee.lastName}`
                      : 'Unassigned'}
                    {task._count.attachments > 0 && ` • ${task._count.attachments} files`}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button variant="outline" size="sm" onClick={() => setDetailTaskId(task.id)}>
                      Inspect
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => populateEditForm(task)}>
                      Edit
                    </Button>
                    {isManagerOrAdmin && (
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={() => {
                          setDeleteError(null);
                          setDeletingTask(task);
                        }}
                      >
                        Delete
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            ))}
          </div>

          {/* Desktop Table (md+) */}
          <Card className="hidden md:block p-0 overflow-hidden">
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full min-w-[820px] text-left">
                <thead className="bg-secondary/60 text-[10px] uppercase tracking-wider text-muted-foreground border-b border-border/70">
                  <tr>
                    <th className="px-5 py-3.5 font-bold">Task</th>
                    <th className="px-5 py-3.5 font-bold">Stage</th>
                    <th className="px-5 py-3.5 font-bold">Priority</th>
                    <th className="px-5 py-3.5 font-bold">Status</th>
                    <th className="px-5 py-3.5 font-bold">Assignee</th>
                    <th className="px-5 py-3.5 font-bold">Due</th>
                    <th className="px-5 py-3.5 font-bold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70 text-xs">
                  {tasks.map((task) => (
                    <tr key={task.id} className="hover:bg-secondary/30 transition-colors">
                      <td className="px-5 py-4 max-w-xs">
                        <p className="font-bold text-foreground truncate">{task.title}</p>
                        <div className="flex items-center gap-2 text-[11px] text-muted-foreground mt-0.5">
                          <span>{task.project?.name ?? 'No project'}</span>
                          <span>• v{task.version}</span>
                          {task._count.attachments > 0 && (
                            <span className="inline-flex items-center gap-0.5 text-primary font-semibold">
                              <Paperclip className="w-3 h-3" aria-hidden="true" />
                              {task._count.attachments}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-5 py-4 text-foreground">
                        {task.currentStage?.name ?? 'Default'}
                      </td>
                      <td className="px-5 py-4">
                        <Badge variant={getStatusBadgeVariant(task.priority)}>{task.priority}</Badge>
                      </td>
                      <td className="px-5 py-4">
                        <Badge variant={getStatusBadgeVariant(task.status)}>{task.status}</Badge>
                      </td>
                      <td className="px-5 py-4 text-foreground">
                        {task.assignee
                          ? `${task.assignee.firstName} ${task.assignee.lastName}`
                          : 'Unassigned'}
                      </td>
                      <td className="px-5 py-4 text-muted-foreground">
                        {task.dueDate ? formatShortDate(task.dueDate) : '—'}
                      </td>
                      <td className="px-5 py-4 text-right">
                        <div className="inline-flex items-center gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setDetailTaskId(task.id)}
                            aria-label={`Inspect ${task.title}`}
                          >
                            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                            Details
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => populateEditForm(task)}
                            aria-label={`Edit ${task.title}`}
                          >
                            <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                            Edit
                          </Button>
                          {isManagerOrAdmin && (
                            <Button
                              variant="danger"
                              size="sm"
                              onClick={() => {
                                setDeleteError(null);
                                setDeletingTask(task);
                              }}
                              aria-label={`Delete ${task.title}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              Delete
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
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

      {/* Task Detail Modal (includes Attachments + Issues + Activity) */}
      <TaskDetailModal
        taskId={detailTaskId}
        onClose={() => setDetailTaskId(null)}
        onEditTask={(task) => {
          setDetailTaskId(null);
          populateEditForm(task);
        }}
      />

      {/* Create Task Modal */}
      <Modal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        title="Create New Task"
        subtitle="Select an active workflow and enter task requirements."
        icon={<CheckSquare className="w-4 h-4" aria-hidden="true" />}
        maxWidthClassName="max-w-xl"
      >
        <form
          noValidate
          onSubmit={(e) => void handleCreateSubmit(e)}
          className="space-y-4 max-h-[75vh] overflow-y-auto pr-1"
        >
          {createApiError && <AlertBanner variant="error" message={createApiError} />}

          {isEmployee && (
            <AlertBanner
              variant="info"
              message="As an Employee, tasks start on the workflow's default initial stage with default priority, and cannot be assigned to other team members."
            />
          )}

          <Input
            id="create-task-title"
            label="Task Title"
            required
            placeholder="e.g. Inspect Transformer Relay"
            value={createTitle}
            onChange={(e) => setCreateTitle(e.target.value)}
            error={createErrors.title}
          />

          <div className="space-y-1.5">
            <label
              htmlFor="create-task-desc"
              className="block font-sratome font-bold uppercase tracking-wider text-muted-foreground text-[11px]"
            >
              Description (Optional)
            </label>
            <textarea
              id="create-task-desc"
              rows={3}
              value={createDescription}
              onChange={(e) => setCreateDescription(e.target.value)}
              className="w-full bg-background border border-border rounded-xl px-3.5 py-2 text-xs text-foreground focus:outline-none focus:border-primary"
            />
            <FormError message={createErrors.description} />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label
                htmlFor="create-task-workflow"
                className="block font-sratome font-bold uppercase tracking-wider text-muted-foreground text-[11px]"
              >
                Workflow <span className="text-rose-500">*</span>
              </label>
              <select
                id="create-task-workflow"
                value={createWorkflowId}
                onChange={(e) => {
                  setCreateWorkflowId(e.target.value);
                  setCreateStageId('');
                }}
                className="w-full bg-background border border-border rounded-xl px-3 py-2.5 text-xs text-foreground focus:outline-none focus:border-primary"
              >
                <option value="">Select workflow...</option>
                {workflows.map((wf) => (
                  <option key={wf.id} value={wf.id}>
                    {wf.name}
                  </option>
                ))}
              </select>
              <FormError message={createErrors.workflowId} />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="create-task-project"
                className="block font-sratome font-bold uppercase tracking-wider text-muted-foreground text-[11px]"
              >
                Project (Optional)
              </label>
              <select
                id="create-task-project"
                value={createProjectId}
                onChange={(e) => setCreateProjectId(e.target.value)}
                className="w-full bg-background border border-border rounded-xl px-3 py-2.5 text-xs text-foreground focus:outline-none focus:border-primary"
              >
                <option value="">No project</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {isManagerOrAdmin && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <label
                  htmlFor="create-task-stage"
                  className="block font-sratome font-bold uppercase tracking-wider text-muted-foreground text-[11px]"
                >
                  Initial Stage
                </label>
                <select
                  id="create-task-stage"
                  value={createStageId}
                  onChange={(e) => setCreateStageId(e.target.value)}
                  className="w-full bg-background border border-border rounded-xl px-3 py-2.5 text-xs text-foreground focus:outline-none focus:border-primary"
                >
                  <option value="">Default Initial Stage</option>
                  {selectedCreateWorkflow?.stages
                    .slice()
                    .sort((a, b) => a.orderIndex - b.orderIndex)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.orderIndex}. {s.name}
                      </option>
                    ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="create-task-assignee"
                  className="block font-sratome font-bold uppercase tracking-wider text-muted-foreground text-[11px]"
                >
                  Assignee
                </label>
                <select
                  id="create-task-assignee"
                  value={createAssigneeId}
                  onChange={(e) => setCreateAssigneeId(e.target.value)}
                  className="w-full bg-background border border-border rounded-xl px-3 py-2.5 text-xs text-foreground focus:outline-none focus:border-primary"
                >
                  <option value="">Unassigned</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.firstName} {m.lastName}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="create-task-priority"
                  className="block font-sratome font-bold uppercase tracking-wider text-muted-foreground text-[11px]"
                >
                  Priority
                </label>
                <select
                  id="create-task-priority"
                  value={createPriority}
                  onChange={(e) => setCreatePriority(e.target.value as TaskPriority)}
                  className="w-full bg-background border border-border rounded-xl px-3 py-2.5 text-xs text-foreground focus:outline-none focus:border-primary"
                >
                  {TASK_PRIORITY_VALUES.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <label
                htmlFor="create-task-status"
                className="block font-sratome font-bold uppercase tracking-wider text-muted-foreground text-[11px]"
              >
                Status
              </label>
              <select
                id="create-task-status"
                value={createStatus}
                onChange={(e) => setCreateStatus(e.target.value as TaskStatus)}
                className="w-full bg-background border border-border rounded-xl px-3 py-2.5 text-xs text-foreground focus:outline-none focus:border-primary"
              >
                {(isEmployee ? (['TODO', 'IN_PROGRESS'] as const) : TASK_STATUS_VALUES).map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            <Input
              id="create-task-due"
              label="Due Date"
              type="date"
              value={createDueDate}
              onChange={(e) => setCreateDueDate(e.target.value)}
            />

            <Input
              id="create-task-est"
              label="Estimated Hours"
              type="number"
              min="0"
              step="0.5"
              value={createEstimatedHours}
              onChange={(e) => setCreateEstimatedHours(e.target.value)}
              error={createErrors.estimatedHours}
            />
          </div>

          <Input
            id="create-task-tags"
            label="Tags (Optional)"
            placeholder="e.g. Field, Urgent, Maintenance"
            value={createTags}
            onChange={(e) => setCreateTags(e.target.value)}
            error={createErrors.tags}
          />

          <div className="pt-2 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setIsCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={createMutation.isPending}>
              Create Task
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit Task Modal with Optimistic Concurrency */}
      <Modal
        isOpen={Boolean(editingTask)}
        onClose={() => setEditingTask(null)}
        title="Edit Task"
        subtitle={editingTask ? `Optimistic Lock Version: v${editVersion}` : undefined}
        icon={<Edit3 className="w-4 h-4" aria-hidden="true" />}
        maxWidthClassName="max-w-xl"
      >
        <form
          noValidate
          onSubmit={(e) => void handleEditSubmit(e)}
          className="space-y-4 max-h-[75vh] overflow-y-auto pr-1"
        >
          {editApiError && (
            <AlertBanner
              variant="error"
              title={hasVersionConflict ? 'Optimistic Lock / State Conflict (409)' : 'Update Failed'}
              message={editApiError}
            >
              {hasVersionConflict && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  isLoading={isReloadingLatest}
                  onClick={() => void handleReloadLatestForEdit()}
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  Reload Latest Version
                </Button>
              )}
            </AlertBanner>
          )}

          {isEmployee && (
            <AlertBanner
              variant="info"
              message="Employee restrictions active: priority, assignee, workflow/stage, and approval overrides are locked."
            />
          )}

          <Input
            id="edit-task-title"
            label="Task Title"
            required
            value={editTitle}
            onChange={(e) => setEditTitle(e.target.value)}
            error={editErrors.title}
          />

          <div className="space-y-1.5">
            <label
              htmlFor="edit-task-desc"
              className="block font-sratome font-bold uppercase tracking-wider text-muted-foreground text-[11px]"
            >
              Description
            </label>
            <textarea
              id="edit-task-desc"
              rows={3}
              value={editDescription}
              onChange={(e) => setEditDescription(e.target.value)}
              className="w-full bg-background border border-border rounded-xl px-3.5 py-2 text-xs text-foreground focus:outline-none focus:border-primary"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label
                htmlFor="edit-task-project"
                className="block font-sratome font-bold uppercase tracking-wider text-muted-foreground text-[11px]"
              >
                Project
              </label>
              <select
                id="edit-task-project"
                value={editProjectId}
                onChange={(e) => setEditProjectId(e.target.value)}
                className="w-full bg-background border border-border rounded-xl px-3 py-2.5 text-xs text-foreground focus:outline-none focus:border-primary"
              >
                <option value="">No project</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="edit-task-status"
                className="block font-sratome font-bold uppercase tracking-wider text-muted-foreground text-[11px]"
              >
                Status
              </label>
              <select
                id="edit-task-status"
                value={editStatus}
                onChange={(e) => setEditStatus(e.target.value as TaskStatus)}
                className="w-full bg-background border border-border rounded-xl px-3 py-2.5 text-xs text-foreground focus:outline-none focus:border-primary"
              >
                {(isEmployee ? EMPLOYEE_EDIT_STATUS_VALUES : TASK_STATUS_VALUES).map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {isManagerOrAdmin && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <label
                  htmlFor="edit-task-stage"
                  className="block font-sratome font-bold uppercase tracking-wider text-muted-foreground text-[11px]"
                >
                  Workflow Stage
                </label>
                <select
                  id="edit-task-stage"
                  value={editStageId}
                  onChange={(e) => setEditStageId(e.target.value)}
                  className="w-full bg-background border border-border rounded-xl px-3 py-2.5 text-xs text-foreground focus:outline-none focus:border-primary"
                >
                  {editWorkflowStages.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.orderIndex}. {s.name}
                      {s.requiresApproval ? ' (Approval)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="edit-task-assignee"
                  className="block font-sratome font-bold uppercase tracking-wider text-muted-foreground text-[11px]"
                >
                  Assignee
                </label>
                <select
                  id="edit-task-assignee"
                  value={editAssigneeId}
                  onChange={(e) => setEditAssigneeId(e.target.value)}
                  className="w-full bg-background border border-border rounded-xl px-3 py-2.5 text-xs text-foreground focus:outline-none focus:border-primary"
                >
                  <option value="">Unassigned</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.firstName} {m.lastName}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="edit-task-priority"
                  className="block font-sratome font-bold uppercase tracking-wider text-muted-foreground text-[11px]"
                >
                  Priority
                </label>
                <select
                  id="edit-task-priority"
                  value={editPriority}
                  onChange={(e) => setEditPriority(e.target.value as TaskPriority)}
                  className="w-full bg-background border border-border rounded-xl px-3 py-2.5 text-xs text-foreground focus:outline-none focus:border-primary"
                >
                  {TASK_PRIORITY_VALUES.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              id="edit-task-due"
              label="Due Date"
              type="date"
              value={editDueDate}
              onChange={(e) => setEditDueDate(e.target.value)}
            />
            <Input
              id="edit-task-est"
              label="Estimated Hours"
              type="number"
              min="0"
              step="0.5"
              value={editEstimatedHours}
              onChange={(e) => setEditEstimatedHours(e.target.value)}
              error={editErrors.estimatedHours}
            />
            <Input
              id="edit-task-actual"
              label="Actual Hours"
              type="number"
              min="0"
              step="0.5"
              value={editActualHours}
              onChange={(e) => setEditActualHours(e.target.value)}
              error={editErrors.actualHours}
            />
          </div>

          <Input
            id="edit-task-tags"
            label="Tags"
            value={editTags}
            onChange={(e) => setEditTags(e.target.value)}
            error={editErrors.tags}
          />

          <div className="pt-2 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setEditingTask(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={updateMutation.isPending}>
              Save Task (v{editVersion})
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        isOpen={Boolean(deletingTask)}
        onClose={() => setDeletingTask(null)}
        title="Delete Task"
        subtitle={deletingTask?.title}
        icon={<Trash2 className="w-4 h-4" aria-hidden="true" />}
      >
        <div className="space-y-4 text-xs text-muted-foreground">
          {deleteError && <AlertBanner variant="error" message={deleteError} />}
          <p>
            Are you sure you want to delete <strong className="text-foreground">{deletingTask?.title}</strong>?
            All private attachments associated with this task will also be removed on the server.
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setDeletingTask(null)}>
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

export default TasksPage;
