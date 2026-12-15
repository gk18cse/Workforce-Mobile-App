import fs from 'node:fs/promises';
import path from 'node:path';
import { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { AppError } from './errorHandler';

export const MAX_ATTACHMENT_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

const ALLOWED_EXTENSIONS_BY_MIME: Record<string, readonly string[]> = {
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'application/pdf': ['.pdf'],
  'text/plain': ['.txt'],
};

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PRIVATE_UPLOAD_ROOT = path.resolve(process.cwd(), 'storage', 'attachments');

export function detectMagicMime(buffer: Buffer, originalName: string): string | null {
  if (buffer.length === 0) {
    return null;
  }

  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(PNG_MAGIC)) {
    return 'image/png';
  }

  if (buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
    return 'application/pdf';
  }

  const ext = path.extname(originalName).toLowerCase();
  if (ext === '.txt' && !buffer.includes(0x00)) {
    try {
      const decoder = new TextDecoder('utf-8', { fatal: true });
      decoder.decode(buffer);
      return 'text/plain';
    } catch {
      return null;
    }
  }

  return null;
}

export function validateAttachmentBuffer(file: Express.Multer.File): string {
  if (!file.buffer || file.buffer.length === 0) {
    throw new AppError('Uploaded file cannot be empty', 400);
  }

  if (file.size > MAX_ATTACHMENT_SIZE_BYTES || file.buffer.length > MAX_ATTACHMENT_SIZE_BYTES) {
    throw new AppError('File exceeds maximum allowed size of 5 MB', 413);
  }

  const detectedMime = detectMagicMime(file.buffer, file.originalname);
  if (!detectedMime) {
    throw new AppError('Unsupported or invalid file content. Allowed types: JPEG, PNG, PDF, TXT', 400);
  }

  const allowedExtensions = ALLOWED_EXTENSIONS_BY_MIME[detectedMime];
  const ext = path.extname(file.originalname).toLowerCase();
  if (!allowedExtensions || !allowedExtensions.includes(ext)) {
    throw new AppError('File extension does not match file content', 400);
  }

  if (file.mimetype && file.mimetype !== 'application/octet-stream' && file.mimetype !== detectedMime) {
    throw new AppError('Declared MIME type does not match verified file content', 400);
  }

  return detectedMime;
}

export function resolveSafeAttachmentPath(storageKey: string): string {
  if (!storageKey || path.isAbsolute(storageKey)) {
    throw new AppError('Invalid attachment storage path', 400);
  }

  const normalized = path.normalize(storageKey);
  if (normalized.startsWith('..') || normalized.includes(`..${path.sep}`)) {
    throw new AppError('Invalid attachment storage path', 400);
  }

  const resolved = path.resolve(PRIVATE_UPLOAD_ROOT, normalized);
  const relative = path.relative(PRIVATE_UPLOAD_ROOT, resolved);

  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new AppError('Invalid attachment storage path', 400);
  }

  return resolved;
}

export async function savePrivateAttachment(storageKey: string, buffer: Buffer): Promise<void> {
  const targetPath = resolveSafeAttachmentPath(storageKey);
  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  await fs.writeFile(targetPath, buffer);
}

export async function readPrivateAttachment(storageKey: string): Promise<Buffer> {
  const targetPath = resolveSafeAttachmentPath(storageKey);
  return fs.readFile(targetPath);
}

export async function removePrivateAttachment(storageKey: string): Promise<void> {
  const targetPath = resolveSafeAttachmentPath(storageKey);
  await fs.rm(targetPath, { force: true });
}

const multerInstance = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_ATTACHMENT_SIZE_BYTES,
    files: 1,
  },
});

export function uploadTaskAttachmentMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const single = multerInstance.single('file');
  single(req, res, (err: unknown) => {
    if (!err) {
      next();
      return;
    }

    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        next(new AppError('File exceeds maximum allowed size of 5 MB', 413));
        return;
      }
      next(new AppError(`File upload error: ${err.message}`, 400));
      return;
    }

    next(err);
  });
}
