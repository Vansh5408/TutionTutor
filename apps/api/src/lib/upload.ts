import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';

export const MAX_KYC_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

export type VerifiedMime = 'image/png' | 'image/jpeg' | 'application/pdf';

const EXTENSION_BY_MIME: Record<VerifiedMime, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'application/pdf': '.pdf',
};

/**
 * Inspects file header magic bytes instead of trusting client Content-Type or extension.
 */
export function detectVerifiedMime(buffer: Buffer): VerifiedMime | null {
  if (buffer.length < 8) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  // PDF: %PDF-
  if (
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46 &&
    buffer[4] === 0x2d
  ) {
    return 'application/pdf';
  }

  return null;
}

export function resolveSafeUploadPath(storageKey: string): string {
  const uploadRoot = path.resolve(env.UPLOAD_DIR);
  const safeBase = path.basename(storageKey);
  if (safeBase !== storageKey || safeBase.includes('..')) {
    throw new Error('Invalid storage key');
  }
  const resolved = path.resolve(uploadRoot, safeBase);
  if (!resolved.startsWith(uploadRoot + path.sep)) {
    throw new Error('Path traversal blocked');
  }
  return resolved;
}

export async function saveValidatedKycFile(
  buffer: Buffer,
): Promise<{ storageKey: string; mimeType: VerifiedMime; sizeBytes: number }> {
  if (buffer.length === 0 || buffer.length > MAX_KYC_FILE_BYTES) {
    throw new Error('File must be between 1 byte and 5 MB');
  }

  const mimeType = detectVerifiedMime(buffer);
  if (!mimeType) {
    throw new Error('Unsupported or spoofed file type. Only PNG, JPEG, and PDF are allowed.');
  }

  const uploadRoot = path.resolve(env.UPLOAD_DIR);
  await fs.mkdir(uploadRoot, { recursive: true });

  const storageKey = `${crypto.randomUUID()}${EXTENSION_BY_MIME[mimeType]}`;
  const targetPath = resolveSafeUploadPath(storageKey);
  await fs.writeFile(targetPath, buffer);

  return {
    storageKey,
    mimeType,
    sizeBytes: buffer.length,
  };
}
