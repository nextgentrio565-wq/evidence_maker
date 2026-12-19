import { describe, expect, it, vi } from 'vitest';
import { chainHash, sha256Hex } from '../crypto';
import { buildManifest } from '../export';
import { verifyEvidence } from '../verify';
import type { CaseRow, ChunkRow } from '../types';

const storage = vi.hoisted(() => ({
  getChunksOrdered: vi.fn(),
  listCases: vi.fn(),
}));

vi.mock('../storage', () => storage);

const CASE_ID = '123e4567-e89b-42d3-a456-426614174000';
const START = '2024-01-02T03:04:05.000Z';
const END = '2024-01-02T03:04:15.000Z';

describe('manifest and verifier roundtrip', () => {
  it('authenticates a manifest built from in-memory case and chunk rows', async () => {
    const chunkBytes = [new Uint8Array([1, 2, 3]), new Uint8Array([4, 5, 6])];
    const chunks: ChunkRow[] = [];
    let previousHash: string | null = null;
    let elapsedMs = 0;

    for (const [index, bytes] of chunkBytes.entries()) {
      const chainedHash = await chainHash(index, bytes, CASE_ID, START, previousHash);
      chunks.push({
        case_id: CASE_ID,
        chunk_index: index,
        blob: new Blob([bytes]),
        size_bytes: bytes.length,
        elapsed_ms_start: elapsedMs,
        elapsed_ms_end: elapsedMs + 5000,
        sealed_at: END,
        chunk_hash: await sha256Hex(bytes),
        chained_hash: chainedHash,
        gps: null,
        anchor_status: 'PENDING',
        server_timestamp_ist: null,
        attempts: 0,
      });
      previousHash = chainedHash;
      elapsedMs += 5000;
    }

    const video = new Blob(chunks.map(chunk => chunk.blob), { type: 'video/webm' });
    const caseRow: CaseRow = {
      case_id: CASE_ID,
      start_timestamp: START,
      end_timestamp: END,
      duration_ms: elapsedMs,
      mime_type: 'video/webm',
      status: 'COMPLETE',
      chunk_count: chunks.length,
      final_file_hash: await sha256Hex(await video.arrayBuffer()),
      video_size_bytes: video.size,
      gps_start: null,
      device: { device_type: 'Mobile/Browser', user_agent: 'test', make_model: 'Test device' },
      created_at: 0,
    };

    const manifest = await buildManifest(caseRow, chunks, 'Test device');
    const verification = await verifyEvidence(await video.arrayBuffer(), manifest, {
      lookupAnchors: async () => null,
    });

    expect(verification.ok).toBe(true);
    if (verification.ok) {
      expect(verification.result.verdict).toBe('AUTHENTIC');
      expect(verification.result.found_file_hash).toBe(manifest.final_file_hash);
    }
    expect(storage.getChunksOrdered).not.toHaveBeenCalled();
    expect(storage.listCases).not.toHaveBeenCalled();
  });
});
