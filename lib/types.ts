export type Hex64 = string; // ^[0-9a-f]{64}$

export interface GpsFix {
  lat: number;
  lon: number;
  accuracy_m: number;
  captured_at: string;           // UTC ISO-8601 ms, 'Z'
}

export interface ManifestChunk {
  index: number;                 // 0-based, contiguous
  offset_bytes: number;          // start offset within the exported video file
  size_bytes: number;
  elapsed_ms_start: number;      // performance.now()/event.timeStamp-derived ms from recording start (0 for chunk 0)
  elapsed_ms_end: number;        // round(e.timeStamp - t0); next chunk starts at previous end
  sealed_at: string;             // UTC ISO-8601 ms, 'Z' (== AnchorRequest.timestamp)
  chunk_hash: Hex64;
  chained_hash: Hex64;
  gps: GpsFix | null;
  anchor: {
    status: 'ANCHORED' | 'PENDING';
    server_timestamp_ist: string | null;  // YYYY-MM-DDTHH:mm:ss.sss+05:30
  };
}

export interface CaseManifest {
  manifest_version: 1;
  hash_spec_id: 'TEW-HASH-v1';
  app_version: string;
  case_id: string;               // UUID v4 lowercase (hash-bound, verbatim)
  start_timestamp: string;       // UTC ISO-8601 ms, 'Z' (hash-bound, verbatim)
  end_timestamp: string;         // UTC ISO-8601 ms, 'Z'
  duration_ms: number;
  timeslice_ms: 5000;
  mime_type: string;             // exact string used by MediaRecorder
  video_filename: string;        // evidence_<case_id>.<webm|mp4>
  capture_source?: 'LIVE' | 'IMPORTED';
  video_size_bytes: number;      // must equal Σ chunks[i].size_bytes
  final_file_hash: Hex64;        // §3.3
  chain_head: Hex64;             // == chunks[N-1].chained_hash
  chunk_count: number;           // == chunks.length
  chunks: ManifestChunk[];
  device: {
    device_type: 'Mobile/Browser';
    user_agent: string;
    make_model: string;          // captureDevice result or user-entered fallback
  };
  gps_start: GpsFix | null;      // local only; never anchored
}

export interface AnchorRequest {         // POST /api/anchor — the ONLY data that leaves the device
  case_id: string;
  chunk_index: number;                   // integer ≥ 0
  chunk_hash: Hex64;
  chained_hash: Hex64;
  timestamp: string;                     // client sealed_at, UTC ISO-8601 ms 'Z'
}

export interface AnchorResponse {
  ok: true;
  status: 'ANCHORED' | 'DUPLICATE';      // DUPLICATE = identical payload re-sent (safe retry)
  case_id: string;
  chunk_index: number;
  server_timestamp_ist: string;          // YYYY-MM-DDTHH:mm:ss.sss+05:30
}

export interface AnchorError {
  ok: false;
  code: 'BAD_REQUEST' | 'UNKNOWN_FIELD' | 'CONFLICT' | 'RATE_LIMITED' | 'SERVER_ERROR';
  message: string;
}

// GET /api/anchor?case_id=<uuid>  — used by the Verifier (hashes only);
// construct the query with encodeURIComponent(case_id)
export interface AnchorRecord {
  case_id: string;
  chunk_index: number;
  chunk_hash: Hex64;
  chained_hash: Hex64;
  client_timestamp: string;
  server_timestamp_ist: string;
}
export interface AnchorLookupResponse {
  ok: true;
  case_id: string;
  records: AnchorRecord[];               // sorted by chunk_index asc; [] if unknown case
}

export type Verdict = 'AUTHENTIC' | 'ALTERED';

export type FailureKind =
  | 'CHUNK_HASH_MISMATCH'      // layout intact, bytes differ in chunk i
  | 'CHUNK_COUNT_MISMATCH'     // truncated at a chunk boundary, or anchor has more chunks
  | 'WHOLE_FILE_MISMATCH'      // re-encoded / trimmed / extra bytes; boundaries unalignable
  | 'ANCHOR_MISMATCH';         // manifest hashes disagree with anchored hashes

export interface ChunkMismatch {
  index: number;                         // 0-based
  elapsed_range_label: string;           // "00:10–00:15"
  wall_clock_ist_range: string;          // "16:32:18–16:32:23 IST"
  expected_chunk_hash: Hex64;
  found_chunk_hash: Hex64;
  expected_chained_hash: Hex64;
  found_chained_hash: Hex64;
}

export interface VerificationResult {
  verdict: Verdict;
  case_id: string;
  unchanged_since_ist: string | null;    // set when AUTHENTIC
  time_source: 'ANCHOR' | 'DEVICE_CLOCK' | null;
  failure: null | {
    kind: FailureKind;
    message: string;                     // exact UI string from §4
    first_mismatch: ChunkMismatch | null;            // CHUNK_HASH_MISMATCH / ANCHOR_MISMATCH
    count_mismatch: { expected: number; found: number } | null;
    whole_file: { expected: Hex64; found: Hex64 } | null;
  };
  checks: {
    whole_file_hash_match: boolean;
    file_size_matches_manifest: boolean; // L === S
    chunks_verified: number;             // verified before first failure (or N)
    chunk_count_expected: number;
    chunk_count_found: number | null;
  };
  anchor: {
    status: 'MATCH' | 'PARTIAL' | 'MISMATCH' | 'UNREACHABLE' | 'NOT_FOUND';
    records_checked: number;
  };
  found_file_hash: Hex64;                // shown for cross-check against PDF Page 2
  duration_ms: number;                   // verification time (target < 3000)
}

export interface CaseRow {
  case_id: string;                       // PK
  start_timestamp: string;
  end_timestamp: string | null;          // null while recording
  duration_ms: number;
  mime_type: string;
  status: 'RECORDING' | 'COMPLETE';
  chunk_count: number;
  final_file_hash: Hex64 | null;
  video_size_bytes: number | null;
  gps_start: GpsFix | null;
  capture_source?: 'LIVE' | 'IMPORTED';
  device: CaseManifest['device'];
  created_at: number;                    // epoch ms, for "newest first"
}

export interface ChunkRow {
  case_id: string;                       // compound PK [case_id+chunk_index]
  chunk_index: number;
  blob: Blob;                            // raw chunk, local only
  size_bytes: number;
  elapsed_ms_start: number;              // previous chunk's elapsed end; 0 for chunk 0
  elapsed_ms_end: number;                // round(e.timeStamp - t0)
  sealed_at: string;
  chunk_hash: Hex64;
  chained_hash: Hex64;
  gps: GpsFix | null;
  anchor_status: 'PENDING' | 'ANCHORING' | 'ANCHORED';
  server_timestamp_ist: string | null;
  attempts: number;
}
