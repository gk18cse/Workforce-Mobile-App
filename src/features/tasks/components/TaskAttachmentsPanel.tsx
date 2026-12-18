import { Download, FileText, Loader2, Paperclip, RefreshCw, Upload } from 'lucide-react';
import { useRef, useState, type ChangeEvent } from 'react';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { AlertBanner } from '../../../components/ui/FormError';
import { useToast } from '../../../components/ui/useToast';
import { ApiError } from '../../../lib/apiClient';
import type { TaskAttachmentItem } from '../../../types/workforce';
import { formatDateTime } from '../../dashboard/utils/formatters';
import { tasksApi } from '../tasksApi';
import { validateAttachmentFile } from '../tasksSchemas';
import { useTaskMutations } from '../useTasks';

interface TaskAttachmentsPanelProps {
  taskId: string;
  attachments: TaskAttachmentItem[];
  onUploaded?: () => Promise<unknown>;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function TaskAttachmentsPanel({
  taskId,
  attachments,
  onUploaded,
}: TaskAttachmentsPanelProps) {
  const { showSuccess, showError } = useToast();
  const { uploadAttachmentMutation } = useTaskMutations();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    setValidationError(null);
    setUploadError(null);

    const file = event.target.files?.[0] ?? null;
    if (!file) {
      setSelectedFile(null);
      return;
    }

    const result = validateAttachmentFile(file);
    if (!result.valid) {
      setSelectedFile(null);
      setValidationError(result.error ?? 'Invalid file selected.');
      return;
    }

    setSelectedFile(file);
  };

  const performUpload = async (fileToUpload: File | null) => {
    const check = validateAttachmentFile(fileToUpload);
    if (!check.valid || !fileToUpload) {
      setValidationError(check.error ?? 'Select a valid file before uploading.');
      return;
    }

    setValidationError(null);
    setUploadError(null);

    try {
      const res = await uploadAttachmentMutation.mutateAsync({
        taskId,
        file: fileToUpload,
      });
      setSelectedFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      await onUploaded?.();
      showSuccess('Attachment Uploaded', `${res.attachment.originalName} uploaded securely.`);
    } catch (error) {
      const msg =
        error instanceof ApiError
          ? error.message
          : 'Failed to upload attachment. You can retry safely.';
      setUploadError(msg);
      showError('Upload Failed', msg);
    }
  };

  const handleDownload = async (att: TaskAttachmentItem) => {
    setDownloadingId(att.id);
    try {
      const result = await tasksApi.downloadAttachment(taskId, att.id);
      const fileName = result.fileName || att.originalName;
      if (typeof URL.createObjectURL === 'function') {
        const objectUrl = URL.createObjectURL(result.blob);
        const anchor = document.createElement('a');
        anchor.href = objectUrl;
        anchor.download = fileName;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        URL.revokeObjectURL(objectUrl);
      }
      showSuccess('Download Ready', `Downloaded ${fileName}.`);
    } catch (error) {
      const msg =
        error instanceof ApiError ? error.message : 'Unable to download attachment.';
      showError('Download Failed', msg);
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="space-y-3 pt-3 border-t border-border/60">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Paperclip className="w-4 h-4 text-primary" aria-hidden="true" />
          <h4 className="font-sratome font-bold uppercase tracking-wider text-xs text-foreground">
            Private Attachments ({attachments.length})
          </h4>
        </div>
        <span className="text-[11px] text-muted-foreground">
          Max 5 MB • JPG, PNG, PDF, TXT (magic-byte verified)
        </span>
      </div>

      {/* Upload Box */}
      <div className="p-3 bg-background border border-border/80 rounded-xl space-y-2.5 text-xs">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            aria-label="Choose attachment file"
            accept=".jpg,.jpeg,.png,.pdf,.txt,image/jpeg,image/png,application/pdf,text/plain"
            onChange={handleFileChange}
            disabled={uploadAttachmentMutation.isPending}
            className="flex-1 text-xs text-muted-foreground file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-border file:text-xs file:font-semibold file:bg-card file:text-foreground hover:file:bg-secondary cursor-pointer"
          />

          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={!selectedFile || uploadAttachmentMutation.isPending}
            isLoading={uploadAttachmentMutation.isPending}
            onClick={() => void performUpload(selectedFile)}
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Upload File</span>
          </Button>
        </div>

        {selectedFile && !uploadAttachmentMutation.isPending && (
          <p className="text-[11px] text-muted-foreground">
            Ready to upload: <strong className="text-foreground">{selectedFile.name}</strong> (
            {formatFileSize(selectedFile.size)})
          </p>
        )}

        {uploadAttachmentMutation.isPending && (
          <div className="flex items-center gap-2 text-xs text-primary font-semibold" role="status">
            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            <span>Uploading and verifying file signature...</span>
          </div>
        )}

        {validationError && <AlertBanner variant="error" message={validationError} />}

        {uploadError && (
          <AlertBanner variant="error" title="Upload Error" message={uploadError}>
            {selectedFile && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void performUpload(selectedFile)}
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                Retry Upload
              </Button>
            )}
          </AlertBanner>
        )}
      </div>

      {/* Attachment List */}
      {attachments.length === 0 ? (
        <p className="text-xs text-muted-foreground py-2">
          No attachments uploaded for this task yet.
        </p>
      ) : (
        <div className="space-y-2">
          {attachments.map((att) => (
            <div
              key={att.id}
              className="p-2.5 bg-background border border-border/70 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                  <FileText className="w-4 h-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="font-semibold text-foreground truncate">{att.originalName}</p>
                  <div className="flex flex-wrap items-center gap-2 text-[10px] text-muted-foreground">
                    <Badge variant="neutral">{att.mimeType}</Badge>
                    <span>{formatFileSize(att.sizeBytes)}</span>
                    <span>•</span>
                    <span>{formatDateTime(att.createdAt)}</span>
                  </div>
                </div>
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={downloadingId === att.id}
                isLoading={downloadingId === att.id}
                onClick={() => void handleDownload(att)}
                aria-label={`Download ${att.originalName}`}
                className="shrink-0"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                Download
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
