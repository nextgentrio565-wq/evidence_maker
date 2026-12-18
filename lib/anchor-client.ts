import type {
  AnchorLookupResponse,
  AnchorError,
  AnchorRecord,
  AnchorResponse,
  ChunkRow,
} from './types';
import { getPendingChunks, updateChunkAnchor } from './storage';

export interface AnchorStatusUpdate {
  caseId: string;
  chunkIndex: number;
  status: ChunkRow['anchor_status'];
}

type StatusListener = (update: AnchorStatusUpdate) => void;
type ErrorListener = (error: Error) => void;

const inFlight = new Map<string, Promise<void>>();
const retryTimers = new Map<string, ReturnType<typeof setTimeout>>();
const statusListeners = new Set<StatusListener>();
const errorListeners = new Set<ErrorListener>();

function keyFor(caseId: string, chunkIndex: number): string {
  return `${caseId}:${chunkIndex}`;
}

function emitStatus(update: AnchorStatusUpdate): void {
  for (const listener of statusListeners) {
    listener(update);
  }
}

function emitError(error: Error): void {
  for (const listener of errorListeners) {
    listener(error);
  }
}

function retryDelay(attempts: number): number {
  return Math.min(1000 * (2 ** Math.max(0, attempts - 1)), 30_000);
}

function scheduleRetry(row: ChunkRow, attempts: number): void {
  const key = keyFor(row.case_id, row.chunk_index);
  if (retryTimers.has(key)) {
    return;
  }

  const timer = setTimeout(() => {
    retryTimers.delete(key);
    void anchorChunk(row).catch(error => {
      if (error instanceof Error && error.message.includes('CONFLICT')) {
        emitError(error);
      }
    });
  }, retryDelay(attempts));
  retryTimers.set(key, timer);
}

function isAnchorResponse(value: unknown): value is AnchorResponse {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return record.ok === true
    && (record.status === 'ANCHORED' || record.status === 'DUPLICATE')
    && typeof record.case_id === 'string'
    && typeof record.chunk_index === 'number'
    && typeof record.server_timestamp_ist === 'string';
}

function isAnchorError(value: unknown): value is AnchorError {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return record.ok === false
    && typeof record.code === 'string'
    && typeof record.message === 'string';
}

function isAnchorRecord(value: unknown): value is AnchorRecord {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return typeof record.case_id === 'string'
    && typeof record.chunk_index === 'number'
    && typeof record.chunk_hash === 'string'
    && typeof record.chained_hash === 'string'
    && typeof record.client_timestamp === 'string'
    && typeof record.server_timestamp_ist === 'string';
}

function isAnchorLookupResponse(value: unknown): value is AnchorLookupResponse {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return record.ok === true
    && typeof record.case_id === 'string'
    && Array.isArray(record.records)
    && record.records.every(isAnchorRecord);
}

export function anchorChunk(row: ChunkRow): Promise<void> {
  const key = keyFor(row.case_id, row.chunk_index);
  const existing = inFlight.get(key);
  if (existing) {
    return existing;
  }

  const timer = retryTimers.get(key);
  if (timer !== undefined) {
    clearTimeout(timer);
    retryTimers.delete(key);
  }

  const request = (async () => {
    const attempts = row.attempts + 1;
    await updateChunkAnchor(row.case_id, row.chunk_index, 'ANCHORING', null, attempts);
    emitStatus({ caseId: row.case_id, chunkIndex: row.chunk_index, status: 'ANCHORING' });

    try {
      const payload = {
        case_id: row.case_id,
        chunk_index: row.chunk_index,
        chunk_hash: row.chunk_hash,
        chained_hash: row.chained_hash,
        timestamp: row.sealed_at,
      };
      const response = await fetch('/api/anchor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      let responseBody: unknown;
      try {
        responseBody = await response.json();
      } catch {
        throw new Error('Anchor service returned an invalid response.');
      }

      if (response.status === 409) {
        const conflictMessage = isAnchorError(responseBody)
          ? responseBody.message
          : 'Anchor conflict: a different record already exists for this chunk.';
        throw new Error(`CONFLICT: ${conflictMessage}`);
      }
      if (response.status === 429) {
        throw new Error('RATE_LIMITED: Anchor service asked to retry.');
      }
      if (!response.ok) {
        throw new Error(`Anchor request failed with status ${response.status}.`);
      }
      if (!isAnchorResponse(responseBody)
        || responseBody.case_id !== row.case_id
        || responseBody.chunk_index !== row.chunk_index) {
        throw new Error('Anchor service returned an invalid response.');
      }

      await updateChunkAnchor(
        row.case_id,
        row.chunk_index,
        'ANCHORED',
        responseBody.server_timestamp_ist,
        attempts,
      );
      emitStatus({ caseId: row.case_id, chunkIndex: row.chunk_index, status: 'ANCHORED' });
    } catch (error) {
      await updateChunkAnchor(row.case_id, row.chunk_index, 'PENDING', null, attempts);
      emitStatus({ caseId: row.case_id, chunkIndex: row.chunk_index, status: 'PENDING' });

      if (error instanceof Error && error.message.includes('CONFLICT')) {
        emitError(error);
        throw error;
      }

      scheduleRetry({ ...row, attempts }, attempts);
      throw error;
    }
  })();

  inFlight.set(key, request);
  void request.finally(() => inFlight.delete(key)).catch(() => undefined);
  return request;
}

export async function lookupAnchors(caseId: string, timeoutMs = 2000): Promise<AnchorLookupResponse> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`/api/anchor?case_id=${encodeURIComponent(caseId)}`, {
      method: 'GET',
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`Anchor lookup failed with status ${response.status}.`);
    }
    const body: unknown = await response.json();
    if (!isAnchorLookupResponse(body) || body.case_id !== caseId) {
      throw new Error('Anchor lookup returned an invalid response.');
    }
    return body;
  } finally {
    clearTimeout(timeout);
  }
}

export async function retryPending(): Promise<void> {
  for (const timer of retryTimers.values()) {
    clearTimeout(timer);
  }
  retryTimers.clear();

  const pending = await getPendingChunks();
  await Promise.all(pending.map(row => anchorChunk(row).catch(() => undefined)));
}

async function retryPendingAndReport(): Promise<void> {
  try {
    await retryPending();
  } catch (error) {
    emitError(error instanceof Error ? error : new Error('Pending anchors could not be retried.'));
  }
}

export function startRetryLoop(
  onStatus?: StatusListener,
  onError?: ErrorListener,
): () => void {
  if (onStatus) {
    statusListeners.add(onStatus);
  }
  if (onError) {
    errorListeners.add(onError);
  }

  const handleOnline = () => {
    void retryPendingAndReport();
  };
  window.addEventListener('online', handleOnline);
  void retryPendingAndReport();

  return () => {
    window.removeEventListener('online', handleOnline);
    if (onStatus) {
      statusListeners.delete(onStatus);
    }
    if (onError) {
      errorListeners.delete(onError);
    }
  };
}
