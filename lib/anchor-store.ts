import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { AnchorRecord, AnchorRequest } from './types';

type AnchorDatabaseRow = {
  case_id: string;
  chunk_index: number;
  chunk_hash: string;
  chained_hash: string;
  client_timestamp: string;
  server_timestamp_ist: string;
};

type Database = {
  public: {
    Tables: {
      anchors: {
        Row: AnchorDatabaseRow;
        Insert: AnchorDatabaseRow;
        Update: Partial<AnchorDatabaseRow>;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
  };
};

export type InsertAnchorResult =
  | { status: 'ANCHORED'; record: AnchorRecord }
  | { status: 'DUPLICATE'; record: AnchorRecord }
  | { status: 'CONFLICT' };

const localAnchors = new Map<string, AnchorRecord>();
let supabaseClient: SupabaseClient<Database> | undefined;

function getSupabaseClient(): SupabaseClient<Database> | null {
  const url = process.env.SUPABASE_URL;
  if (!url) {
    return null;
  }

  const key = process.env.SUPABASE_SERVICE_KEY;
  if (!key) {
    throw new Error('SUPABASE_SERVICE_KEY is required when SUPABASE_URL is configured');
  }

  supabaseClient ??= createClient<Database>(url, key);
  return supabaseClient;
}

function anchorKey(caseId: string, chunkIndex: number): string {
  return `${caseId}:${chunkIndex}`;
}

function matchesPayload(record: AnchorRecord, request: AnchorRequest): boolean {
  return record.chunk_hash === request.chunk_hash
    && record.chained_hash === request.chained_hash
    && record.client_timestamp === request.timestamp;
}

function toRecord(request: AnchorRequest, serverTimestampIst: string): AnchorRecord {
  return {
    case_id: request.case_id,
    chunk_index: request.chunk_index,
    chunk_hash: request.chunk_hash,
    chained_hash: request.chained_hash,
    client_timestamp: request.timestamp,
    server_timestamp_ist: serverTimestampIst,
  };
}

export async function insertAnchor(
  request: AnchorRequest,
  serverTimestampIst: string,
): Promise<InsertAnchorResult> {
  const client = getSupabaseClient();
  if (!client) {
    const key = anchorKey(request.case_id, request.chunk_index);
    const existing = localAnchors.get(key);
    if (existing) {
      return matchesPayload(existing, request)
        ? { status: 'DUPLICATE', record: existing }
        : { status: 'CONFLICT' };
    }

    const record = toRecord(request, serverTimestampIst);
    localAnchors.set(key, record);
    return { status: 'ANCHORED', record };
  }

  const newRecord = toRecord(request, serverTimestampIst);
  const { data: inserted, error: insertError } = await client
    .from('anchors')
    .insert({
      case_id: newRecord.case_id,
      chunk_index: newRecord.chunk_index,
      chunk_hash: newRecord.chunk_hash,
      chained_hash: newRecord.chained_hash,
      client_timestamp: newRecord.client_timestamp,
      server_timestamp_ist: newRecord.server_timestamp_ist,
    })
    .select('*')
    .single();

  if (!insertError) {
    return { status: 'ANCHORED', record: inserted };
  }
  if (insertError.code !== '23505') {
    throw new Error(`Anchor insert failed: ${insertError.code}`);
  }

  const { data: existing, error: lookupError } = await client
    .from('anchors')
    .select('*')
    .eq('case_id', request.case_id)
    .eq('chunk_index', request.chunk_index)
    .maybeSingle();

  if (lookupError || !existing) {
    throw new Error(`Anchor duplicate lookup failed: ${lookupError?.code ?? 'NOT_FOUND'}`);
  }

  return matchesPayload(existing, request)
    ? { status: 'DUPLICATE', record: existing }
    : { status: 'CONFLICT' };
}

export async function getAnchors(caseId: string): Promise<AnchorRecord[]> {
  const client = getSupabaseClient();
  if (!client) {
    return Array.from(localAnchors.values())
      .filter(record => record.case_id === caseId)
      .sort((a, b) => a.chunk_index - b.chunk_index);
  }

  const { data, error } = await client
    .from('anchors')
    .select('*')
    .eq('case_id', caseId)
    .order('chunk_index', { ascending: true });

  if (error) {
    throw new Error(`Anchor lookup failed: ${error.code}`);
  }
  return data;
}
