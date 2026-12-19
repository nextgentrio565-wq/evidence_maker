import Dexie, { type Table } from 'dexie';
import { sha256Hex } from './crypto';
import type { CaseRow, ChunkRow, GpsFix } from './types';

class EvidenceDatabase extends Dexie {
  declare cases: Table<CaseRow, string>;
  declare chunks: Table<ChunkRow, [string, number]>;

  constructor() {
    super('tew');
    this.version(1).stores({
      cases: 'case_id, created_at, status',
      chunks: '[case_id+chunk_index], case_id, anchor_status',
    });
  }
}

let database: EvidenceDatabase | undefined;

function getDatabase(): EvidenceDatabase {
  database ??= new EvidenceDatabase();
  return database;
}

export async function createCase(row: CaseRow): Promise<void> {
  await getDatabase().cases.add(row);
}

export async function putChunk(row: ChunkRow): Promise<void> {
  await getDatabase().chunks.add(row);
}

export async function getChunksOrdered(caseId: string): Promise<ChunkRow[]> {
  return getDatabase().chunks
    .where('case_id')
    .equals(caseId)
    .sortBy('chunk_index');
}

export async function recoverInterruptedRecordings(): Promise<void> {
  const db = getDatabase();
  const interruptedCases = await db.cases.where('status').equals('RECORDING').toArray();

  for (const row of interruptedCases) {
    const chunks = await getChunksOrdered(row.case_id);
    if (chunks.length === 0) {
      continue;
    }

    chunks.forEach((chunk, index) => {
      if (chunk.case_id !== row.case_id || chunk.chunk_index !== index) {
        throw new Error(`Cannot recover ${row.case_id}: stored chunk indexes are not contiguous.`);
      }
      if (chunk.size_bytes !== chunk.blob.size) {
        throw new Error(`Cannot recover ${row.case_id}: a stored chunk has an invalid size.`);
      }
    });

    const video = new Blob(chunks.map(chunk => chunk.blob), { type: row.mime_type });
    const finalFileHash = await sha256Hex(await video.arrayBuffer());
    const lastChunk = chunks[chunks.length - 1];

    await db.transaction('rw', db.cases, async () => {
      const current = await db.cases.get(row.case_id);
      if (current?.status === 'RECORDING') {
        await finalizeCase(row.case_id, {
          end_timestamp: lastChunk.sealed_at,
          duration_ms: lastChunk.elapsed_ms_end,
          status: 'COMPLETE',
          chunk_count: chunks.length,
          final_file_hash: finalFileHash,
          video_size_bytes: video.size,
        });
      }
    });
  }
}

export async function finalizeCase(
  caseId: string,
  updates: Pick<CaseRow, 'end_timestamp' | 'duration_ms' | 'status' | 'chunk_count' | 'final_file_hash' | 'video_size_bytes'>,
): Promise<void> {
  await getDatabase().cases.update(caseId, updates);
}

export async function updateCaseGps(caseId: string, gpsStart: GpsFix | null): Promise<void> {
  await getDatabase().cases.update(caseId, { gps_start: gpsStart });
}

export async function updateChunkAnchor(
  caseId: string,
  chunkIndex: number,
  anchorStatus: ChunkRow['anchor_status'],
  serverTimestampIst: string | null,
  attempts?: number,
): Promise<void> {
  const updates: Partial<ChunkRow> = {
    anchor_status: anchorStatus,
    server_timestamp_ist: serverTimestampIst,
  };
  if (attempts !== undefined) {
    updates.attempts = attempts;
  }
  await getDatabase().chunks.update([caseId, chunkIndex], updates);
}

export async function listCases(): Promise<CaseRow[]> {
  return getDatabase().cases.orderBy('created_at').reverse().toArray();
}

export async function getPendingChunks(): Promise<ChunkRow[]> {
  const db = getDatabase();
  const pendingChunks = await db.chunks
    .where('anchor_status')
    .anyOf('PENDING', 'ANCHORING')
    .toArray();
  const caseIds = [...new Set(pendingChunks.map(chunk => chunk.case_id))];
  const cases = await db.cases.bulkGet(caseIds);
  const casesById = new Map(cases
    .filter((row): row is CaseRow => row !== undefined)
    .map(row => [row.case_id, row]));

  return pendingChunks.filter(chunk => {
    const row = casesById.get(chunk.case_id);
    return row !== undefined
      && (row.capture_source !== 'IMPORTED' || row.status === 'COMPLETE');
  });
}
