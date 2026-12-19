'use client';

import packageJson from '../package.json';
import { anchorChunk } from './anchor-client';
import { chainHash, sha256Hex } from './crypto';
import {
  createCase,
  finalizeCase,
  putChunk,
} from './storage';
import type { CaseRow, ChunkRow } from './types';

export const IMPORT_CHUNK_BYTES = 8 * 1024 * 1024;

const MAX_IMPORT_BYTES = 60 * 1024 * 1024;
const MIME_TYPES: Record<string, string> = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

function getFileExtension(fileName: string): string {
  return fileName.split('.').at(-1)?.toLowerCase() ?? '';
}

export async function sealImportedFile(
  file: File,
  onProgress?: (sealed: number, total: number) => void,
): Promise<string> {
  const extension = getFileExtension(file.name);
  const mimeType = MIME_TYPES[extension];
  if (!mimeType) {
    throw new Error('Choose an MP4, WebM, MOV, JPG, PNG, or WebP file.');
  }
  if (file.size === 0) {
    throw new Error('The selected file is empty. Choose a non-empty video or photo.');
  }
  if (file.size > MAX_IMPORT_BYTES) {
    throw new Error('Files must be 60 MB or smaller to seal.');
  }

  const caseId = crypto.randomUUID();
  const startTimestamp = new Date().toISOString();
  const totalChunks = Math.ceil(file.size / IMPORT_CHUNK_BYTES);
  const caseRow: CaseRow = {
    case_id: caseId,
    start_timestamp: startTimestamp,
    end_timestamp: null,
    duration_ms: 0,
    mime_type: mimeType,
    status: 'RECORDING',
    chunk_count: 0,
    final_file_hash: null,
    video_size_bytes: null,
    gps_start: null,
    capture_source: 'IMPORTED',
    device: {
      device_type: 'Mobile/Browser',
      user_agent: typeof navigator === 'undefined' ? '' : navigator.userAgent,
      make_model: '',
    },
    created_at: Date.now(),
  };
  const chunkRows: ChunkRow[] = [];
  let previousChainedHash: string | null = null;
  for (let index = 0; index < totalChunks; index += 1) {
    const offset = index * IMPORT_CHUNK_BYTES;
    const blob = file.slice(offset, Math.min(offset + IMPORT_CHUNK_BYTES, file.size), mimeType);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const chunkHash = await sha256Hex(bytes);
    const chainedHash = await chainHash(
      index,
      bytes,
      caseId,
      startTimestamp,
      previousChainedHash,
    );
    const chunk: ChunkRow = {
      case_id: caseId,
      chunk_index: index,
      blob,
      size_bytes: blob.size,
      elapsed_ms_start: 0,
      elapsed_ms_end: 0,
      sealed_at: new Date().toISOString(),
      chunk_hash: chunkHash,
      chained_hash: chainedHash,
      gps: null,
      anchor_status: 'PENDING',
      server_timestamp_ist: null,
      attempts: 0,
    };

    await putChunk(chunk);
    chunkRows.push(chunk);
    previousChainedHash = chainedHash;
    onProgress?.(chunkRows.length, totalChunks);
  }

  const finalFileHash = await sha256Hex(await file.arrayBuffer());
  await createCase(caseRow);
  await finalizeCase(caseId, {
    end_timestamp: new Date().toISOString(),
    duration_ms: 0,
    status: 'COMPLETE',
    chunk_count: chunkRows.length,
    final_file_hash: finalFileHash,
    video_size_bytes: file.size,
  });

  for (const chunk of chunkRows) {
    void anchorChunk(chunk).catch(() => undefined);
  }
  return caseId;
}
