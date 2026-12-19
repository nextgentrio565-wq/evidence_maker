import { describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { chainHash, sha256Hex } from '../crypto';
import { buildManifest } from '../export';
import {
  anchorStatusMessage,
  authenticResultTitle,
  noIndependentAnchorMessage,
  readEvidenceInput,
  validateManifest,
  verifyEvidence,
} from '../verify';
import type {
  AnchorLookupResponse,
  CaseManifest,
  CaseRow,
  ChunkRow,
  ManifestChunk,
} from '../types';

const CASE_ID = '123e4567-e89b-42d3-a456-426614174000';
const START = '2024-01-02T03:04:05.000Z';
const END = '2024-01-02T03:04:15.000Z';
const ANCHOR_TIME = '2024-01-02T08:34:06.000+05:30';

interface Fixture {
  video: Uint8Array;
  manifest: CaseManifest;
}

async function createFixture(
  byteChunks: Uint8Array[] = [new Uint8Array([1, 2, 3]), new Uint8Array([4, 5, 6])],
): Promise<Fixture> {
  const chunks: ManifestChunk[] = [];
  const allBytes = new Uint8Array(byteChunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let fileOffset = 0;
  let previousHash: string | null = null;
  for (let index = 0; index < byteChunks.length; index += 1) {
    const bytes = byteChunks[index];
    allBytes.set(bytes, fileOffset);
    const chunkHash = await sha256Hex(bytes);
    const chainedHash = await chainHash(index, bytes, CASE_ID, START, previousHash);
    const elapsedStart = index === 0 ? 0 : chunks[index - 1].elapsed_ms_end;
    const elapsedEnd = elapsedStart + 5000;
    chunks.push({
      index,
      offset_bytes: fileOffset,
      size_bytes: bytes.length,
      elapsed_ms_start: elapsedStart,
      elapsed_ms_end: elapsedEnd,
      sealed_at: START,
      chunk_hash: chunkHash,
      chained_hash: chainedHash,
      gps: null,
      anchor: { status: 'ANCHORED', server_timestamp_ist: ANCHOR_TIME },
    });
    fileOffset += bytes.length;
    previousHash = chainedHash;
  }
  return {
    video: allBytes,
    manifest: {
      manifest_version: 1,
      hash_spec_id: 'TEW-HASH-v1',
      app_version: '1.0.0',
      case_id: CASE_ID,
      start_timestamp: START,
      end_timestamp: END,
      duration_ms: byteChunks.length * 5000,
      timeslice_ms: 5000,
      mime_type: 'video/webm',
      video_filename: `evidence_${CASE_ID}.webm`,
      video_size_bytes: allBytes.length,
      final_file_hash: await sha256Hex(allBytes),
      chain_head: chunks[chunks.length - 1].chained_hash,
      chunk_count: chunks.length,
      chunks,
      device: { device_type: 'Mobile/Browser', user_agent: 'test', make_model: 'test' },
      gps_start: null,
    },
  };
}

function asBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.slice().buffer;
}

function lookupFor(manifest: CaseManifest): AnchorLookupResponse {
  return {
    ok: true,
    case_id: manifest.case_id,
    records: manifest.chunks.map(chunk => ({
      case_id: manifest.case_id,
      chunk_index: chunk.index,
      chunk_hash: chunk.chunk_hash,
      chained_hash: chunk.chained_hash,
      client_timestamp: chunk.sealed_at,
      server_timestamp_ist: ANCHOR_TIME,
    })),
  };
}

async function verify(fixture: Fixture, lookup?: AnchorLookupResponse | null) {
  return verifyEvidence(asBuffer(fixture.video), fixture.manifest, {
    lookupAnchors: async () => lookup === undefined ? lookupFor(fixture.manifest) : lookup,
  });
}

describe('verification result display', () => {
  it('does not format a missing unchanged-since time for altered results', () => {
    expect(authenticResultTitle({
      verdict: 'ALTERED',
      unchanged_since_ist: null,
    })).toBe('');
  });
});

describe('verifyEvidence tamper matrix', () => {
  it('builds a manifest from ordered chunks and detects corrupted stored video bytes', async () => {
    const fixture = await createFixture();
    const caseRow: CaseRow = {
      case_id: CASE_ID,
      start_timestamp: START,
      end_timestamp: END,
      duration_ms: fixture.manifest.duration_ms,
      mime_type: fixture.manifest.mime_type,
      status: 'COMPLETE',
      chunk_count: fixture.manifest.chunk_count,
      final_file_hash: fixture.manifest.final_file_hash,
      video_size_bytes: fixture.manifest.video_size_bytes,
      gps_start: null,
      device: fixture.manifest.device,
      created_at: 0,
    };
    const chunkRows: ChunkRow[] = fixture.manifest.chunks.map(chunk => ({
      case_id: CASE_ID,
      chunk_index: chunk.index,
      blob: new Blob([asBuffer(fixture.video.subarray(
        chunk.offset_bytes,
        chunk.offset_bytes + chunk.size_bytes,
      ))]),
      size_bytes: chunk.size_bytes,
      elapsed_ms_start: chunk.elapsed_ms_start,
      elapsed_ms_end: chunk.elapsed_ms_end,
      sealed_at: chunk.sealed_at,
      chunk_hash: chunk.chunk_hash,
      chained_hash: chunk.chained_hash,
      gps: chunk.gps,
      anchor_status: 'ANCHORED',
      server_timestamp_ist: ANCHOR_TIME,
      attempts: 1,
    }));

    const manifest = await buildManifest(caseRow, chunkRows, 'updated model');
    expect(manifest.device.make_model).toBe('updated model');
    expect(manifest.chunks.map(chunk => chunk.offset_bytes)).toEqual([0, 3]);
    expect(manifest.final_file_hash).toBe(fixture.manifest.final_file_hash);

    await expect(buildManifest({ ...caseRow, final_file_hash: '0'.repeat(64) }, chunkRows, ''))
      .rejects.toThrow('STORAGE_CORRUPTION');
    await expect(buildManifest(caseRow, [chunkRows[1], chunkRows[0]], ''))
      .rejects.toThrow('contiguous');
  });

  it('authenticates unchanged bytes using matching anchors', async () => {
    const fixture = await createFixture();
    const result = await verify(fixture);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.result.verdict).toBe('AUTHENTIC');
      expect(result.result.found_file_hash).toBe(fixture.manifest.final_file_hash);
      expect(result.result.anchor.status).toBe('MATCH');
      expect(result.result.time_source).toBe('ANCHOR');
    }
  });

  it('detects an edit-and-regenerate fresh-case forgery as not independently anchored', async () => {
    const fixture = await createFixture();
    const changed = new Uint8Array(fixture.video);
    changed[0] ^= 0xff;
    const newChunkHash = await sha256Hex(changed.subarray(0, 3));
    const newChainedHash = await chainHash(0, changed.subarray(0, 3), CASE_ID, START, null);
    fixture.manifest.chunks[0].chunk_hash = newChunkHash;
    fixture.manifest.chunks[0].chained_hash = newChainedHash;
    fixture.manifest.chunks[1].chained_hash = await chainHash(
      1,
      changed.subarray(3),
      CASE_ID,
      START,
      newChainedHash,
    );
    fixture.manifest.chain_head = fixture.manifest.chunks[1].chained_hash;
    fixture.manifest.final_file_hash = await sha256Hex(changed);
    const result = await verifyEvidence(asBuffer(changed), fixture.manifest, {
      lookupAnchors: async () => ({ ok: true, case_id: CASE_ID, records: [] }),
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.result.verdict).toBe('AUTHENTIC');
      expect(result.result.anchor.status).toBe('NOT_FOUND');
      expect(result.result.time_source).toBe('DEVICE_CLOCK');
      expect(noIndependentAnchorMessage(result.result)).toBe('No independent time record matched this pack.');
    }
  });

  it('detects a byte flip inside the first chunk', async () => {
    const fixture = await createFixture();
    fixture.video[1] ^= 0xff;
    const result = await verifyEvidence(asBuffer(fixture.video), fixture.manifest);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.result.failure?.kind).toBe('CHUNK_HASH_MISMATCH');
      expect(result.result.failure?.first_mismatch?.index).toBe(0);
    }
  });

  it('detects swapped chunks at the first changed boundary', async () => {
    const fixture = await createFixture([new Uint8Array([1, 2]), new Uint8Array([3, 4])]);
    const swapped = new Uint8Array([3, 4, 1, 2]);
    const result = await verifyEvidence(asBuffer(swapped), fixture.manifest);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.result.failure?.kind).toBe('CHUNK_HASH_MISMATCH');
      expect(result.result.failure?.first_mismatch?.index).toBe(0);
    }
  });

  it('reports a boundary truncation as a chunk-count mismatch', async () => {
    const fixture = await createFixture();
    const result = await verifyEvidence(asBuffer(fixture.video.subarray(0, 3)), fixture.manifest);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.result.failure?.kind).toBe('CHUNK_COUNT_MISMATCH');
      expect(result.result.failure?.count_mismatch).toEqual({ expected: 2, found: 1 });
    }
  });

  it('reports a mid-chunk truncation as a whole-file mismatch', async () => {
    const fixture = await createFixture();
    const result = await verifyEvidence(asBuffer(fixture.video.subarray(0, 4)), fixture.manifest);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.result.failure?.kind).toBe('WHOLE_FILE_MISMATCH');
    }
  });

  it('reports appended bytes as a whole-file mismatch', async () => {
    const fixture = await createFixture();
    const appended = new Uint8Array([...fixture.video, 7]);
    const result = await verifyEvidence(asBuffer(appended), fixture.manifest);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.result.failure?.kind).toBe('WHOLE_FILE_MISMATCH');
    }
  });

  it('detects a self-consistent regenerated manifest that disagrees with anchors', async () => {
    const fixture = await createFixture();
    const changed = new Uint8Array(fixture.video);
    changed[0] ^= 0xff;
    const edited = await createFixture([changed.subarray(0, 3), changed.subarray(3)]);
    const result = await verifyEvidence(asBuffer(edited.video), edited.manifest, {
      lookupAnchors: async () => lookupFor(fixture.manifest),
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.result.failure?.kind).toBe('ANCHOR_MISMATCH');
      expect(result.result.failure?.message).toBe('Anchor record disagrees with this pack at chunk 1');
    }
  });

  it('does not use the submitted filename when verifying unchanged bytes', async () => {
    const fixture = await createFixture();
    const result = await verify(fixture);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.result.verdict).toBe('AUTHENTIC');
    }
  });

  it('accepts a renamed raw video when paired with its manifest', async () => {
    const fixture = await createFixture();
    const input = await readEvidenceInput([
      new File([asBuffer(fixture.video)], 'renamed-copy.bin'),
      new File([JSON.stringify(fixture.manifest)], 'manifest.json'),
    ]);
    expect(input.ok).toBe(true);
    if (input.ok) {
      const result = await verifyEvidence(input.video, input.manifest);
      expect(result.ok && result.result.verdict).toBe('AUTHENTIC');
    }
  });

  it('allows offline verification but marks the time as unanchored', async () => {
    const fixture = await createFixture();
    const result = await verifyEvidence(asBuffer(fixture.video), fixture.manifest, {
      lookupAnchors: async () => { throw new Error('offline'); },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.result.verdict).toBe('AUTHENTIC');
      expect(result.result.anchor.status).toBe('UNREACHABLE');
      expect(noIndependentAnchorMessage(result.result)).toBe('No independent time record matched this pack.');
    }
  });

  it('detects a manifest chunk hash edit', async () => {
    const fixture = await createFixture();
    fixture.manifest.chunks[0].chunk_hash = '0'.repeat(64);
    const result = await verify(fixture);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.result.verdict).toBe('ALTERED');
      expect(result.result.failure?.kind).toBe('CHUNK_HASH_MISMATCH');
    }
  });

  it('flags extra anchor indexes and a squatted pending index', async () => {
    const fixture = await createFixture();
    const extra = lookupFor(fixture.manifest);
    extra.records.push({
      ...extra.records[1],
      chunk_index: 2,
    });
    const extraResult = await verify(fixture, extra);
    expect(extraResult.ok).toBe(true);
    if (extraResult.ok) {
      expect(extraResult.result.failure?.message).toBe('Anchor record lists chunks not in this pack');
    }

    fixture.manifest.chunks[1].anchor = { status: 'PENDING', server_timestamp_ist: null };
    const squatted = lookupFor(fixture.manifest);
    squatted.records[1].chunk_hash = '0'.repeat(64);
    const squattedResult = await verify(fixture, squatted);
    expect(squattedResult.ok).toBe(true);
    if (squattedResult.ok) {
      expect(squattedResult.result.failure?.kind).toBe('ANCHOR_MISMATCH');
      expect(squattedResult.result.failure?.message).toBe('Anchor record disagrees with this pack at chunk 2');
    }
  });

  it('reports whole-file mismatch for a zero-byte file and N=1 truncation', async () => {
    const fixture = await createFixture();
    const emptyResult = await verifyEvidence(asBuffer(new Uint8Array()), fixture.manifest);
    expect(emptyResult.ok && emptyResult.result.failure?.kind).toBe('WHOLE_FILE_MISMATCH');

    const oneChunk = await createFixture([new Uint8Array([1, 2, 3])]);
    const truncated = await verifyEvidence(asBuffer(new Uint8Array()), oneChunk.manifest);
    expect(truncated.ok && truncated.result.failure?.kind).toBe('WHOLE_FILE_MISMATCH');
  });

  it('detects duplicate-chunk bytes and a flip in the final chunk', async () => {
    const duplicate = await createFixture([new Uint8Array([1, 2]), new Uint8Array([3, 4])]);
    const duplicateBytes = new Uint8Array([1, 2, 1, 2]);
    const duplicateResult = await verifyEvidence(asBuffer(duplicateBytes), duplicate.manifest);
    expect(duplicateResult.ok && duplicateResult.result.failure?.kind).toBe('CHUNK_HASH_MISMATCH');

    const fixture = await createFixture();
    fixture.video[5] ^= 0xff;
    const result = await verifyEvidence(asBuffer(fixture.video), fixture.manifest);
    expect(result.ok && result.result.failure?.first_mismatch?.index).toBe(1);
  });

  it('gives boundary chunk-count mismatch precedence over an earlier chunk edit', async () => {
    const fixture = await createFixture();
    const truncated = new Uint8Array(fixture.video.subarray(0, 3));
    truncated[0] ^= 0xff;
    const result = await verifyEvidence(asBuffer(truncated), fixture.manifest);
    expect(result.ok && result.result.failure?.kind).toBe('CHUNK_COUNT_MISMATCH');
  });

  it('bounds a stalled anchor lookup to two seconds', async () => {
    vi.useFakeTimers();
    const fixture = await createFixture();
    const pending = verifyEvidence(asBuffer(fixture.video), fixture.manifest, {
      lookupAnchors: () => new Promise<AnchorLookupResponse>(() => undefined),
    });
    await vi.advanceTimersByTimeAsync(2000);
    const result = await pending;
    vi.useRealTimers();
    expect(result.ok && result.result.anchor.status).toBe('UNREACHABLE');
  });

  it('marks partial anchors and formats their count', async () => {
    const fixture = await createFixture();
    const lookup = lookupFor(fixture.manifest);
    lookup.records.pop();
    const result = await verify(fixture, lookup);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.result.anchor.status).toBe('PARTIAL');
      expect(anchorStatusMessage(result.result)).toBe('1 of 2 chunks anchored');
      expect(noIndependentAnchorMessage(result.result)).toBe('No independent time record matched this pack.');
    }
  });

  it('returns an input error for a ZIP containing two videos', async () => {
    const fixture = await createFixture();
    const zip = new JSZip();
    zip.file('manifest.json', JSON.stringify(fixture.manifest));
    zip.file(fixture.manifest.video_filename, asBuffer(fixture.video));
    zip.file('other.webm', asBuffer(fixture.video));
    const bytes = await zip.generateAsync({ type: 'uint8array' });
    const input = await readEvidenceInput([
      new File([asBuffer(bytes)], 'pack.zip', { type: 'application/zip' }),
    ]);
    expect(input.ok).toBe(false);
    if (!input.ok) {
      expect(input.input_error).toBe('The ZIP must contain exactly one video file.');
    }
  });

  it.each(['webm', 'mp4', 'mov', 'jpg', 'jpeg', 'png', 'webp'])(
    'accepts %s media filenames in manifests and Evidence Pack ZIPs',
    async extension => {
      const fixture = await createFixture();
      fixture.manifest.video_filename = `evidence_${CASE_ID}.${extension}`;
      expect(validateManifest(fixture.manifest)).toBeNull();

      const zip = new JSZip();
      zip.file('manifest.json', JSON.stringify(fixture.manifest));
      zip.file(fixture.manifest.video_filename, asBuffer(fixture.video));
      const bytes = await zip.generateAsync({ type: 'uint8array' });
      const input = await readEvidenceInput([
        new File([asBuffer(bytes)], 'pack.zip', { type: 'application/zip' }),
      ]);
      expect(input.ok).toBe(true);
    },
  );

  it.each([
    ['zero chunk size', (manifest: CaseManifest) => { manifest.chunks[0].size_bytes = 0; }],
    ['fractional chunk size', (manifest: CaseManifest) => { manifest.chunks[0].size_bytes = 1.5; }],
    ['unsafe chunk size', (manifest: CaseManifest) => { manifest.chunks[0].size_bytes = Number.MAX_SAFE_INTEGER + 1; }],
    ['invalid offset', (manifest: CaseManifest) => { manifest.chunks[0].offset_bytes = 1; }],
    ['fractional offset', (manifest: CaseManifest) => { manifest.chunks[0].offset_bytes = 0.5; }],
    ['unsafe offset', (manifest: CaseManifest) => { manifest.chunks[0].offset_bytes = Number.MAX_SAFE_INTEGER + 1; }],
    ['uppercase hash', (manifest: CaseManifest) => { manifest.chunks[0].chunk_hash = manifest.chunks[0].chunk_hash.toUpperCase(); }],
    ['invalid UUID', (manifest: CaseManifest) => { manifest.case_id = 'not-a-uuid'; }],
    ['invalid timestamp', (manifest: CaseManifest) => { manifest.start_timestamp = '2024-02-30T03:04:05.000Z'; }],
  ])('returns an input error for %s', async (_label, mutate) => {
    const fixture = await createFixture();
    mutate(fixture.manifest);
    const result = await verifyEvidence(asBuffer(fixture.video), fixture.manifest);
    expect(result.ok).toBe(false);
  });
});
