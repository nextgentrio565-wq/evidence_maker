import JSZip from 'jszip';
import { chainHash, isHex64, sha256Hex } from './crypto';
import { formatElapsed, formatIst } from './time';
import type {
  AnchorLookupResponse,
  CaseManifest,
  ChunkMismatch,
  ManifestChunk,
  VerificationResult,
} from './types';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const UTC_TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const IST_TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}\+05:30$/;
const NO_ANCHOR_MESSAGE = 'No independent time record matched this pack.';
const MEDIA_EXTENSIONS = ['webm', 'mp4', 'mov', 'jpg', 'jpeg', 'png', 'webp'] as const;

type LookupDependency = (id: string, ms: number) => Promise<AnchorLookupResponse | null>;

type LookupOutcome =
  | { status: 'UNREACHABLE'; response: null }
  | { status: 'NOT_FOUND'; response: AnchorLookupResponse }
  | { status: 'AVAILABLE'; response: AnchorLookupResponse };

type AnchorComparison = {
  status: VerificationResult['anchor']['status'];
  recordsChecked: number;
  failure: NonNullable<VerificationResult['failure']> | null;
  lastTimestamp: string | null;
};

export type EvidenceInput =
  | { ok: false; input_error: string }
  | { ok: true; video: ArrayBuffer; manifest: unknown };

export function authenticResultTitle(
  result: Pick<VerificationResult, 'verdict' | 'unchanged_since_ist'>,
): string {
  if (result.verdict !== 'AUTHENTIC' || result.unchanged_since_ist === null) {
    return '';
  }
  return `✅ Authentic — Unchanged since ${formatIst(result.unchanged_since_ist)} IST`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSafeNonNegativeInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && typeof value === 'number' && value >= 0;
}

function isPositiveSafeInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && typeof value === 'number' && value > 0;
}

function isValidUtcTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || !UTC_TIMESTAMP_PATTERN.test(value)) {
    return false;
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && new Date(parsed).toISOString() === value;
}

function isValidIstTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || !IST_TIMESTAMP_PATTERN.test(value)) {
    return false;
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed)
    && new Date(parsed + 19_800_000).toISOString().replace('Z', '+05:30') === value;
}

function isValidGps(value: unknown): boolean {
  if (value === null) {
    return true;
  }
  if (!isRecord(value)) {
    return false;
  }
  return typeof value.lat === 'number'
    && Number.isFinite(value.lat)
    && value.lat >= -90
    && value.lat <= 90
    && typeof value.lon === 'number'
    && Number.isFinite(value.lon)
    && value.lon >= -180
    && value.lon <= 180
    && typeof value.accuracy_m === 'number'
    && Number.isFinite(value.accuracy_m)
    && value.accuracy_m >= 0
    && isValidUtcTimestamp(value.captured_at);
}

function isValidChunk(value: unknown, index: number, expectedOffset: number): value is ManifestChunk {
  if (!isRecord(value) || !isRecord(value.anchor)) {
    return false;
  }
  const anchorTimestamp = value.anchor.server_timestamp_ist;
  return value.index === index
    && value.offset_bytes === expectedOffset
    && isSafeNonNegativeInteger(value.offset_bytes)
    && isPositiveSafeInteger(value.size_bytes)
    && Number.isSafeInteger(value.offset_bytes + value.size_bytes)
    && isSafeNonNegativeInteger(value.elapsed_ms_start)
    && isSafeNonNegativeInteger(value.elapsed_ms_end)
    && value.elapsed_ms_end >= value.elapsed_ms_start
    && isValidUtcTimestamp(value.sealed_at)
    && typeof value.chunk_hash === 'string'
    && isHex64(value.chunk_hash)
    && typeof value.chained_hash === 'string'
    && isHex64(value.chained_hash)
    && isValidGps(value.gps)
    && (value.anchor.status === 'ANCHORED' || value.anchor.status === 'PENDING')
    && (anchorTimestamp === null || isValidIstTimestamp(anchorTimestamp));
}

export function validateManifest(value: unknown): string | null {
  if (!isRecord(value)) {
    return 'Manifest must be a JSON object.';
  }
  if (value.manifest_version !== 1) {
    return 'Unsupported manifest version.';
  }
  if (value.hash_spec_id !== 'TEW-HASH-v1') {
    return 'Unsupported hash specification.';
  }
  if (typeof value.case_id !== 'string' || !UUID_PATTERN.test(value.case_id)) {
    return 'Manifest case ID is not a valid lowercase UUID.';
  }
  if (!isValidUtcTimestamp(value.start_timestamp) || !isValidUtcTimestamp(value.end_timestamp)) {
    return 'Manifest timestamps must be valid UTC timestamps.';
  }
  if (!isSafeNonNegativeInteger(value.duration_ms) || value.duration_ms < 0) {
    return 'Manifest duration is invalid.';
  }
  if (value.timeslice_ms !== 5000) {
    return 'Manifest timeslice is invalid.';
  }
  if (typeof value.app_version !== 'string' || typeof value.mime_type !== 'string') {
    return 'Manifest metadata is incomplete.';
  }
  if (!isRecord(value.device)
    || value.device.device_type !== 'Mobile/Browser'
    || typeof value.device.user_agent !== 'string'
    || typeof value.device.make_model !== 'string') {
    return 'Manifest device details are invalid.';
  }
  if (!isValidGps(value.gps_start)) {
    return 'Manifest GPS details are invalid.';
  }
  if (value.capture_source !== undefined
    && value.capture_source !== 'LIVE'
    && value.capture_source !== 'IMPORTED') {
    return 'Manifest capture source is invalid.';
  }
  if (typeof value.video_filename !== 'string'
    || !MEDIA_EXTENSIONS.some(extension =>
      value.video_filename === `evidence_${value.case_id}.${extension}`)) {
    return 'Manifest video filename is invalid.';
  }
  if (!isPositiveSafeInteger(value.video_size_bytes)
    || !isPositiveSafeInteger(value.chunk_count)
    || !Array.isArray(value.chunks)
    || value.chunks.length !== value.chunk_count
    || value.chunks.length === 0) {
    return 'Manifest chunk count or video size is invalid.';
  }

  let offset = 0;
  let previousElapsedEnd = 0;
  for (let index = 0; index < value.chunks.length; index += 1) {
    const chunk = value.chunks[index];
    if (!isValidChunk(chunk, index, offset)) {
      return `Manifest chunk ${index + 1} is invalid.`;
    }
    if (chunk.elapsed_ms_start !== previousElapsedEnd
      || (index === 0 && chunk.elapsed_ms_start !== 0)) {
      return `Manifest chunk ${index + 1} has an invalid elapsed range.`;
    }
    const elapsedEndTimestamp = Date.parse(value.start_timestamp) + chunk.elapsed_ms_end;
    if (!Number.isFinite(elapsedEndTimestamp) || Math.abs(elapsedEndTimestamp) > 8.64e15) {
      return `Manifest chunk ${index + 1} has an invalid elapsed range.`;
    }
    offset += chunk.size_bytes;
    if (!Number.isSafeInteger(offset)) {
      return 'Manifest video size exceeds the safe integer range.';
    }
    previousElapsedEnd = chunk.elapsed_ms_end;
  }
  if (offset !== value.video_size_bytes) {
    return 'Manifest video size does not match the chunk sizes.';
  }
  if (typeof value.final_file_hash !== 'string'
    || !isHex64(value.final_file_hash)
    || typeof value.chain_head !== 'string'
    || !isHex64(value.chain_head)
    || value.chain_head !== value.chunks[value.chunks.length - 1].chained_hash) {
    return 'Manifest file hash or chain head is invalid.';
  }
  return null;
}

function isCaseManifest(value: unknown): value is CaseManifest {
  return validateManifest(value) === null;
}

function isLookupResponse(value: unknown, caseId: string): value is AnchorLookupResponse {
  if (!isRecord(value) || value.ok !== true || value.case_id !== caseId || !Array.isArray(value.records)) {
    return false;
  }
  return value.records.every(record => isRecord(record)
    && record.case_id === caseId
    && isSafeNonNegativeInteger(record.chunk_index)
    && typeof record.chunk_hash === 'string'
    && isHex64(record.chunk_hash)
    && typeof record.chained_hash === 'string'
    && isHex64(record.chained_hash)
    && isValidUtcTimestamp(record.client_timestamp)
    && isValidIstTimestamp(record.server_timestamp_ist));
}

function startLookup(caseId: string, lookup?: LookupDependency): Promise<LookupOutcome> {
  if (!lookup) {
    return Promise.resolve({ status: 'UNREACHABLE', response: null });
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>(resolve => {
    timer = setTimeout(() => resolve(null), 2000);
  });
  const request = Promise.resolve()
    .then(() => lookup(caseId, 2000))
    .catch(() => null);

  return Promise.race([request, timeout])
    .then(response => {
      if (!response || !isLookupResponse(response, caseId)) {
        return { status: 'UNREACHABLE', response: null } as const;
      }
      return response.records.length === 0
        ? { status: 'NOT_FOUND', response } as const
        : { status: 'AVAILABLE', response } as const;
    })
    .finally(() => {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    });
}

function makeChunkMismatch(
  chunk: ManifestChunk,
  index: number,
  expectedChunkHash: string,
  foundChunkHash: string,
  expectedChainedHash: string,
  foundChainedHash: string,
  startTimestamp: string,
): ChunkMismatch {
  const start = new Date(Date.parse(startTimestamp) + chunk.elapsed_ms_start).toISOString();
  const end = new Date(Date.parse(startTimestamp) + chunk.elapsed_ms_end).toISOString();
  return {
    index,
    elapsed_range_label: `${formatElapsed(chunk.elapsed_ms_start)}–${formatElapsed(chunk.elapsed_ms_end)}`,
    wall_clock_ist_range: `${formatIst(start)}–${formatIst(end)} IST`,
    expected_chunk_hash: expectedChunkHash,
    found_chunk_hash: foundChunkHash,
    expected_chained_hash: expectedChainedHash,
    found_chained_hash: foundChainedHash,
  };
}

function mismatchFailure(
  kind: 'CHUNK_HASH_MISMATCH' | 'ANCHOR_MISMATCH',
  mismatch: ChunkMismatch,
): NonNullable<VerificationResult['failure']> {
  const message = kind === 'CHUNK_HASH_MISMATCH'
    ? `Chunk ${mismatch.index + 1} (${mismatch.elapsed_range_label} elapsed) does not match`
    : `Anchor record disagrees with this pack at chunk ${mismatch.index + 1}`;
  return {
    kind,
    message,
    first_mismatch: mismatch,
    count_mismatch: null,
    whole_file: null,
  };
}

function compareAnchors(
  response: AnchorLookupResponse,
  manifest: CaseManifest,
): AnchorComparison {
  const expectedCount = manifest.chunk_count;
  const recordsByIndex = new Map<number, AnchorLookupResponse['records']>();
  for (const record of response.records) {
    const existing = recordsByIndex.get(record.chunk_index) ?? [];
    existing.push(record);
    recordsByIndex.set(record.chunk_index, existing);
  }

  const extraIndexes = [...recordsByIndex.keys()]
    .filter(index => index >= expectedCount)
    .sort((a, b) => a - b);
  const mismatchingIndex = manifest.chunks.findIndex(chunk => {
    const records = recordsByIndex.get(chunk.index);
    return records?.some(record => record.chunk_hash !== chunk.chunk_hash
      || record.chained_hash !== chunk.chained_hash) ?? false;
  });
  const matchingCount = manifest.chunks.filter(chunk => {
    const records = recordsByIndex.get(chunk.index);
    return records?.some(record => record.chunk_hash === chunk.chunk_hash
      && record.chained_hash === chunk.chained_hash) ?? false;
  }).length;
  const lastTimestamp = [...response.records]
    .sort((a, b) => a.chunk_index - b.chunk_index)
    .at(-1)?.server_timestamp_ist ?? null;

  if (extraIndexes.length > 0) {
    const expected = extraIndexes[extraIndexes.length - 1] + 1;
    return {
      status: 'MISMATCH',
      recordsChecked: matchingCount,
      failure: {
        kind: 'CHUNK_COUNT_MISMATCH',
        message: 'Anchor record lists chunks not in this pack',
        first_mismatch: null,
        count_mismatch: { expected, found: expectedCount },
        whole_file: null,
      },
      lastTimestamp,
    };
  }
  if (mismatchingIndex >= 0) {
    const chunk = manifest.chunks[mismatchingIndex];
    const anchorRecord = recordsByIndex.get(chunk.index)?.find(record =>
      record.chunk_hash !== chunk.chunk_hash || record.chained_hash !== chunk.chained_hash);
    if (!anchorRecord) {
      throw new Error('Anchor comparison could not locate its mismatch.');
    }
    const mismatch = makeChunkMismatch(
      chunk,
      chunk.index,
      chunk.chunk_hash,
      anchorRecord.chunk_hash,
      chunk.chained_hash,
      anchorRecord.chained_hash,
      manifest.start_timestamp,
    );
    return {
      status: 'MISMATCH',
      recordsChecked: matchingCount,
      failure: mismatchFailure('ANCHOR_MISMATCH', mismatch),
      lastTimestamp,
    };
  }
  return {
    status: matchingCount === expectedCount ? 'MATCH' : 'PARTIAL',
    recordsChecked: matchingCount,
    failure: null,
    lastTimestamp,
  };
}

function countFailure(expected: number, found: number): NonNullable<VerificationResult['failure']> {
  return {
    kind: 'CHUNK_COUNT_MISMATCH',
    message: `Chunk count mismatch: expected ${expected}, found ${found}`,
    first_mismatch: null,
    count_mismatch: { expected, found },
    whole_file: null,
  };
}

function wholeFileFailure(expected: string, found: string): NonNullable<VerificationResult['failure']> {
  return {
    kind: 'WHOLE_FILE_MISMATCH',
    message: 'Whole-file mismatch',
    first_mismatch: null,
    count_mismatch: null,
    whole_file: { expected, found },
  };
}

export async function verifyEvidence(
  video: ArrayBuffer,
  manifest: unknown,
  deps?: { lookupAnchors?: LookupDependency },
): Promise<{ ok: false; input_error: string } | { ok: true; result: VerificationResult }> {
  const startedAt = performance.now();
  if (!isCaseManifest(manifest)) {
    return {
      ok: false,
      input_error: validateManifest(manifest) ?? 'Manifest is invalid.',
    };
  }
  const validManifest = manifest;

  const lookupPromise = startLookup(validManifest.case_id, deps?.lookupAnchors);
  const fileHashPromise = sha256Hex(video);
  const fileSize = video.byteLength;
  const expectedSize = validManifest.video_size_bytes;
  const fileSizeMatches = fileSize === expectedSize;
  const chunkBytes = new Uint8Array(video);
  let chunksVerified = 0;
  let chunkMismatch: ChunkMismatch | null = null;
  let foundCount: number | null = null;
  let previousFoundChainedHash: string | null = null;

  const verifyChunk = async (index: number): Promise<boolean> => {
    const chunk = validManifest.chunks[index];
    const bytes = chunkBytes.subarray(chunk.offset_bytes, chunk.offset_bytes + chunk.size_bytes);
    const foundChunkHash = await sha256Hex(bytes);
    const foundChainedHash = await chainHash(
      index,
      bytes,
      validManifest.case_id,
      validManifest.start_timestamp,
      previousFoundChainedHash,
    );
    if (foundChunkHash !== chunk.chunk_hash || foundChainedHash !== chunk.chained_hash) {
      chunkMismatch = makeChunkMismatch(
        chunk,
        index,
        chunk.chunk_hash,
        foundChunkHash,
        chunk.chained_hash,
        foundChainedHash,
        validManifest.start_timestamp,
      );
      return false;
    }
    chunksVerified += 1;
    previousFoundChainedHash = foundChainedHash;
    return true;
  };

  if (fileSize === expectedSize) {
    for (let index = 0; index < validManifest.chunk_count; index += 1) {
      if (!await verifyChunk(index)) {
        break;
      }
    }
  } else if (fileSize < expectedSize) {
    const boundaryIndex = validManifest.chunks.findIndex(chunk =>
      chunk.index > 0 && chunk.index < validManifest.chunk_count && chunk.offset_bytes === fileSize);
    if (boundaryIndex > 0) {
      foundCount = boundaryIndex;
      for (let index = 0; index < boundaryIndex; index += 1) {
        if (!await verifyChunk(index)) {
          break;
        }
      }
    }
  }

  const [foundFileHash, lookup] = await Promise.all([fileHashPromise, lookupPromise]);
  const wholeFileMatches = foundFileHash === validManifest.final_file_hash;

  let anchor: AnchorComparison;
  if (lookup.status === 'UNREACHABLE') {
    anchor = { status: 'UNREACHABLE', recordsChecked: 0, failure: null, lastTimestamp: null };
  } else if (lookup.status === 'NOT_FOUND') {
    anchor = { status: 'NOT_FOUND', recordsChecked: 0, failure: null, lastTimestamp: null };
  } else {
    anchor = compareAnchors(lookup.response, validManifest);
  }

  let failure: NonNullable<VerificationResult['failure']> | null = null;
  if (anchor.failure?.kind === 'CHUNK_COUNT_MISMATCH') {
    failure = anchor.failure;
  }
  if (!failure && fileSize < expectedSize && foundCount !== null) {
    failure = countFailure(validManifest.chunk_count, foundCount);
  }
  if (!failure && chunkMismatch) {
    failure = mismatchFailure('CHUNK_HASH_MISMATCH', chunkMismatch);
  }
  if (!failure && (!fileSizeMatches || !wholeFileMatches)) {
    failure = wholeFileFailure(validManifest.final_file_hash, foundFileHash);
  }
  if (!failure && anchor.failure) {
    failure = anchor.failure;
  }

  const isAuthentic = failure === null
    && fileSizeMatches
    && wholeFileMatches
    && chunksVerified === validManifest.chunk_count;
  if (!isAuthentic && failure === null) {
    failure = wholeFileFailure(validManifest.final_file_hash, foundFileHash);
  }

  const unchangedSince = anchor.lastTimestamp ?? validManifest.end_timestamp;
  const result: VerificationResult = {
    verdict: isAuthentic ? 'AUTHENTIC' : 'ALTERED',
    case_id: validManifest.case_id,
    unchanged_since_ist: isAuthentic ? unchangedSince : null,
    time_source: isAuthentic ? (anchor.lastTimestamp ? 'ANCHOR' : 'DEVICE_CLOCK') : null,
    failure,
    checks: {
      whole_file_hash_match: wholeFileMatches,
      file_size_matches_manifest: fileSizeMatches,
      chunks_verified: chunksVerified,
      chunk_count_expected: anchor.failure?.count_mismatch?.expected ?? validManifest.chunk_count,
      chunk_count_found: failure?.count_mismatch?.found ?? foundCount,
    },
    anchor: {
      status: anchor.status,
      records_checked: anchor.recordsChecked,
    },
    found_file_hash: foundFileHash,
    duration_ms: Math.round(performance.now() - startedAt),
  };
  return { ok: true, result };
}

export function anchorStatusMessage(result: VerificationResult): string | null {
  if (result.anchor.status !== 'PARTIAL') {
    return null;
  }
  return `${result.anchor.records_checked} of ${result.checks.chunk_count_expected} chunks anchored`;
}

export function noIndependentAnchorMessage(result: VerificationResult): string | null {
  return result.anchor.status === 'MATCH' ? null : NO_ANCHOR_MESSAGE;
}

export async function readEvidenceInput(files: readonly File[]): Promise<EvidenceInput> {
  if (files.length === 1 && files[0].name.toLowerCase().endsWith('.zip')) {
    let zip: JSZip;
    try {
      zip = await JSZip.loadAsync(await files[0].arrayBuffer());
    } catch {
      return { ok: false, input_error: 'The selected ZIP file could not be read.' };
    }
    const entries = Object.values(zip.files).filter(entry =>
      !entry.dir && !entry.name.startsWith('__MACOSX/'));
    const manifests = entries.filter(entry => entry.name.split('/').at(-1) === 'manifest.json');
    if (manifests.length !== 1) {
      return { ok: false, input_error: 'The ZIP must contain exactly one manifest.json file.' };
    }
    let parsedManifest: unknown;
    try {
      parsedManifest = JSON.parse(await manifests[0].async('string')) as unknown;
    } catch {
      return { ok: false, input_error: 'The manifest file contains invalid JSON.' };
    }
    if (!isRecord(parsedManifest) || typeof parsedManifest.video_filename !== 'string') {
      return { ok: false, input_error: 'The manifest does not name a video file.' };
    }
    const videos = entries.filter(entry =>
      /\.(webm|mp4|mov|jpe?g|png|webp)$/i.test(entry.name.split('/').at(-1) ?? ''));
    if (videos.length !== 1) {
      return { ok: false, input_error: 'The ZIP must contain exactly one video file.' };
    }
    const videoEntry = videos[0];
    const basename = videoEntry.name.split('/').at(-1);
    if (basename !== parsedManifest.video_filename) {
      return { ok: false, input_error: 'The ZIP video filename does not match the manifest.' };
    }
    try {
      return {
        ok: true,
        video: await videoEntry.async('arraybuffer'),
        manifest: parsedManifest,
      };
    } catch {
      return { ok: false, input_error: 'The video entry in the ZIP could not be read.' };
    }
  }

  if (files.length !== 2) {
    return { ok: false, input_error: 'Select one Evidence Pack ZIP or a video and manifest.json.' };
  }
  const jsonFiles = files.filter(file => file.name.toLowerCase().endsWith('.json'));
  if (jsonFiles.length !== 1) {
    return { ok: false, input_error: 'Select exactly one .json manifest and one video file.' };
  }
  const videoFile = files.find(file => file !== jsonFiles[0]);
  if (!videoFile) {
    return { ok: false, input_error: 'Select exactly one .json manifest and one video file.' };
  }
  let parsedManifest: unknown;
  try {
    parsedManifest = JSON.parse(new TextDecoder().decode(await jsonFiles[0].arrayBuffer())) as unknown;
  } catch {
    return { ok: false, input_error: 'The manifest file contains invalid JSON.' };
  }
  try {
    return { ok: true, video: await videoFile.arrayBuffer(), manifest: parsedManifest };
  } catch {
    return { ok: false, input_error: 'The video file could not be read.' };
  }
}
