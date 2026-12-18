import { apiClient } from '../../lib/apiClient';
import type {
  PaginatedList,
  TaskAttachmentItem,
  TaskDetail,
  TaskPriority,
  TaskStatus,
  TaskSummary,
} from '../../types/workforce';

export interface ListTasksParams {
  page?: number;
  limit?: number;
  status?: TaskStatus;
  priority?: TaskPriority;
  projectId?: string;
  assigneeId?: string;
  search?: string;
}

export interface CreateTaskPayload {
  title: string;
  description?: string | null;
  projectId?: string | null;
  workflowId: string;
  currentStageId?: string;
  assigneeId?: string | null;
  priority?: TaskPriority;
  status?: TaskStatus;
  dueDate?: string | null;
  estimatedHours?: number | null;
  tags?: string | null;
}

export interface UpdateTaskPayload {
  version: number;
  title?: string;
  description?: string | null;
  projectId?: string | null;
  currentStageId?: string;
  assigneeId?: string | null;
  priority?: TaskPriority;
  status?: TaskStatus;
  dueDate?: string | null;
  estimatedHours?: number | null;
  actualHours?: number | null;
  tags?: string | null;
}

export const tasksApi = {
  list(params: ListTasksParams = {}): Promise<PaginatedList<TaskSummary>> {
    const search = new URLSearchParams();
    if (params.page) search.set('page', String(params.page));
    if (params.limit) search.set('limit', String(params.limit));
    if (params.status) search.set('status', params.status);
    if (params.priority) search.set('priority', params.priority);
    if (params.projectId) search.set('projectId', params.projectId);
    if (params.assigneeId) search.set('assigneeId', params.assigneeId);
    if (params.search?.trim()) search.set('search', params.search.trim());
    const qs = search.toString();
    return apiClient.get<PaginatedList<TaskSummary>>(`/tasks${qs ? `?${qs}` : ''}`);
  },

  getById(id: string): Promise<{ task: TaskDetail }> {
    return apiClient.get<{ task: TaskDetail }>(`/tasks/${encodeURIComponent(id)}`);
  },

  create(payload: CreateTaskPayload): Promise<{ task: TaskSummary }> {
    return apiClient.post<{ task: TaskSummary }>('/tasks', payload);
  },

  update(id: string, payload: UpdateTaskPayload): Promise<{ task: TaskSummary }> {
    return apiClient.put<{ task: TaskSummary }>(`/tasks/${encodeURIComponent(id)}`, payload);
  },

  remove(id: string): Promise<{ deleted: boolean }> {
    return apiClient.delete<{ deleted: boolean }>(`/tasks/${encodeURIComponent(id)}`);
  },

  uploadAttachment(taskId: string, file: File): Promise<{ attachment: TaskAttachmentItem }> {
    const formData = new FormData();
    formData.append('file', file);
    return apiClient.post<{ attachment: TaskAttachmentItem }>(
      `/tasks/${encodeURIComponent(taskId)}/attachments`,
      formData
    );
  },

  downloadAttachment(taskId: string, attachmentId: string) {
    return apiClient.getBlob(
      `/tasks/${encodeURIComponent(taskId)}/attachments/${encodeURIComponent(attachmentId)}`
    );
  },
};
