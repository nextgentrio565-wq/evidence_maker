import Dexie, { type Table } from 'dexie';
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
  return getDatabase().chunks
    .where('anchor_status')
    .anyOf('PENDING', 'ANCHORING')
    .toArray();
}
