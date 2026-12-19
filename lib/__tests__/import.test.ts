import { beforeEach, describe, expect, it, vi } from 'vitest';
import { IMPORT_CHUNK_BYTES, sealImportedFile } from '../importer';
import { buildManifest } from '../export';
import { verifyEvidence } from '../verify';
import type { CaseManifest, CaseRow, ChunkRow } from '../types';

const mocks = vi.hoisted(() => ({
  anchorChunk: vi.fn<(chunk: ChunkRow) => Promise<void>>(),
  createCase: vi.fn<(row: CaseRow) => Promise<void>>(),
  finalizeCase: vi.fn<(
    caseId: string,
    updates: Pick<CaseRow, 'end_timestamp' | 'duration_ms' | 'status' | 'chunk_count' | 'final_file_hash' | 'video_size_bytes'>,
  ) => Promise<void>>(),
  getChunksOrdered: vi.fn<(caseId: string) => Promise<ChunkRow[]>>(),
  listCases: vi.fn<() => Promise<CaseRow[]>>(),
  putChunk: vi.fn<(row: ChunkRow) => Promise<void>>(),
}));

vi.mock('../anchor-client', () => ({ anchorChunk: mocks.anchorChunk }));
vi.mock('../storage', () => ({
  createCase: mocks.createCase,
  finalizeCase: mocks.finalizeCase,
  getChunksOrdered: mocks.getChunksOrdered,
  listCases: mocks.listCases,
  putChunk: mocks.putChunk,
}));

describe('sealImportedFile', () => {
  let caseRow: CaseRow | null;
  let chunkRows: ChunkRow[];
  let events: string[];

  beforeEach(() => {
    caseRow = null;
    chunkRows = [];
    events = [];
    mocks.anchorChunk.mockReset().mockImplementation(async () => {
      events.push('anchor');
    });
    mocks.createCase.mockReset().mockImplementation(async row => {
      caseRow = row;
    });
    mocks.putChunk.mockReset().mockImplementation(async row => {
      chunkRows.push(row);
    });
    mocks.finalizeCase.mockReset().mockImplementation(async (caseId, updates) => {
      if (!caseRow || caseRow.case_id !== caseId) {
        throw new Error('Imported case was not stored before finalization.');
      }
      caseRow = { ...caseRow, ...updates };
      events.push('finalize');
    });
    mocks.getChunksOrdered.mockImplementation(async () => chunkRows);
    mocks.listCases.mockImplementation(async () => caseRow ? [caseRow] : []);
  });

  async function expectAuthenticThenAltered(
    file: File,
    expectedChunks: number,
  ): Promise<CaseManifest> {
    const progress: Array<[number, number]> = [];
    const caseId = await sealImportedFile(file, (sealed, total) => {
      progress.push([sealed, total]);
    });

    expect(caseRow?.case_id).toBe(caseId);
    expect(caseRow?.status).toBe('COMPLETE');
    expect(caseRow?.capture_source).toBe('IMPORTED');
    expect(chunkRows).toHaveLength(expectedChunks);
    expect(progress.at(-1)).toEqual([expectedChunks, expectedChunks]);
    expect(events.indexOf('finalize')).toBeLessThan(events.indexOf('anchor'));

    if (!caseRow) {
      throw new Error('Imported case was not created.');
    }
    const manifest = await buildManifest(caseRow, chunkRows, '');
    expect(manifest.capture_source).toBe('IMPORTED');
    const original = await file.arrayBuffer();
    const authentic = await verifyEvidence(original, manifest);
    expect(authentic.ok).toBe(true);
    if (authentic.ok) {
      expect(authentic.result.verdict).toBe('AUTHENTIC');
    }

    const changed = new Uint8Array(original);
    changed[changed.length - 1] ^= 0xff;
    const altered = await verifyEvidence(changed.slice().buffer, manifest);
    expect(altered.ok).toBe(true);
    if (altered.ok) {
      expect(altered.result.verdict).toBe('ALTERED');
      expect(altered.result.failure?.kind).toBe('CHUNK_HASH_MISMATCH');
    }
    return manifest;
  }

  it('seals and verifies a one-chunk photo and rejects a one-byte change', async () => {
    const file = new File(
      [new Uint8Array([0xff, 0xd8, 0xff, 0x00, 0x01])],
      'photo.jpeg',
      { type: 'image/jpeg' },
    );

    const manifest = await expectAuthenticThenAltered(file, 1);
    expect(manifest.video_filename).toMatch(/\.jpg$/);
  });

  it('seals and verifies a multi-chunk video and rejects a one-byte change', async () => {
    const bytes = new Uint8Array(IMPORT_CHUNK_BYTES + 17);
    bytes[bytes.length - 1] = 0xff;
    const file = new File([bytes], 'clip.mov', { type: 'video/quicktime' });

    const manifest = await expectAuthenticThenAltered(file, 2);
    expect(chunkRows[0].size_bytes).toBe(IMPORT_CHUNK_BYTES);
    expect(chunkRows[1].size_bytes).toBe(17);
    expect(manifest.video_filename).toMatch(/\.mov$/);
  });

  it('rejects empty and unsupported files before creating a case', async () => {
    await expect(sealImportedFile(new File([], 'empty.jpg')))
      .rejects.toThrow('empty');
    await expect(sealImportedFile(new File([new Uint8Array([1])], 'document.pdf')))
      .rejects.toThrow('Choose an MP4');
    const oversizedFile = new File([], 'large.mp4');
    Object.defineProperty(oversizedFile, 'size', { value: 60 * 1024 * 1024 + 1 });
    await expect(sealImportedFile(oversizedFile)).rejects.toThrow('60 MB or smaller');
    expect(mocks.createCase).not.toHaveBeenCalled();
  });
});
