import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { chainHash, sha256Hex } from '../crypto';
import { exportEvidencePack } from '../export';
import type { StateCode } from '../state-config';
import type { CaseManifest, CaseRow, ChunkRow } from '../types';

const mocks = vi.hoisted(() => ({
  getChunksOrdered: vi.fn<(caseId: string) => Promise<ChunkRow[]>>(),
  listCases: vi.fn<() => Promise<CaseRow[]>>(),
  buildEvidencePdf: vi.fn<(
    manifest: CaseManifest,
    state: StateCode,
    makeModel: string,
  ) => Promise<Uint8Array>>(),
}));

vi.mock('../storage', () => ({
  getChunksOrdered: mocks.getChunksOrdered,
  listCases: mocks.listCases,
}));

vi.mock('../pdf', () => ({
  buildEvidencePdf: mocks.buildEvidencePdf,
}));

const CASE_ID = '123e4567-e89b-42d3-a456-426614174000';
const START = '2024-01-02T03:04:05.000Z';
const ANCHOR_TIME = '2024-01-02T08:34:06.000+05:30';

interface ExportFixture {
  row: CaseRow;
  chunks: ChunkRow[];
  refreshedChunks: ChunkRow[];
  bytes: Uint8Array;
}

async function createFixture(): Promise<ExportFixture> {
  const chunkBytes = [new Uint8Array([1, 2]), new Uint8Array([3, 4])];
  const bytes = new Uint8Array([1, 2, 3, 4]);
  const chunks: ChunkRow[] = [];
  let previousHash: string | null = null;

  for (const [index, chunkData] of chunkBytes.entries()) {
    const chunkHash = await sha256Hex(chunkData);
    const chainedHash = await chainHash(index, chunkData, CASE_ID, START, previousHash);
    chunks.push({
      case_id: CASE_ID,
      chunk_index: index,
      blob: new Blob([chunkData]),
      size_bytes: chunkData.length,
      elapsed_ms_start: index * 5000,
      elapsed_ms_end: (index + 1) * 5000,
      sealed_at: START,
      chunk_hash: chunkHash,
      chained_hash: chainedHash,
      gps: null,
      anchor_status: index === 0 ? 'PENDING' : 'ANCHORING',
      server_timestamp_ist: null,
      attempts: 0,
    });
    previousHash = chainedHash;
  }

  const refreshedChunks = chunks.map((chunk, index) => ({
    ...chunk,
    anchor_status: index === 0 ? 'ANCHORED' as const : 'PENDING' as const,
    server_timestamp_ist: index === 0 ? ANCHOR_TIME : null,
  }));
  const row: CaseRow = {
    case_id: CASE_ID,
    start_timestamp: START,
    end_timestamp: '2024-01-02T03:04:15.000Z',
    duration_ms: 10_000,
    mime_type: 'video/webm',
    status: 'COMPLETE',
    chunk_count: chunks.length,
    final_file_hash: await sha256Hex(bytes),
    video_size_bytes: bytes.length,
    gps_start: null,
    device: { device_type: 'Mobile/Browser', user_agent: 'test', make_model: 'Device fallback' },
    created_at: 1,
  };

  return { row, chunks, refreshedChunks, bytes };
}

describe('exportEvidencePack', () => {
  let downloadedArchive: Blob | null;
  let downloadLink: { href: string; download: string; click: () => void; remove: () => void };

  beforeEach(() => {
    downloadedArchive = null;
    downloadLink = {
      href: '',
      download: '',
      click: vi.fn(),
      remove: vi.fn(),
    };
    mocks.getChunksOrdered.mockReset();
    mocks.listCases.mockReset();
    mocks.buildEvidencePdf.mockReset();
    mocks.buildEvidencePdf.mockResolvedValue(new Uint8Array([37, 80, 68, 70]));

    vi.spyOn(URL, 'createObjectURL').mockImplementation(blob => {
      if (blob instanceof Blob) {
        downloadedArchive = blob;
      }
      return 'blob:evidence-pack';
    });
    vi.stubGlobal('document', {
      createElement: vi.fn(() => downloadLink),
      body: { append: vi.fn() },
    });
    vi.stubGlobal('window', { setTimeout: vi.fn() });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('downloads a STORE archive whose video and manifest match the PDF input', async () => {
    const fixture = await createFixture();
    mocks.listCases.mockResolvedValue([fixture.row]);
    mocks.getChunksOrdered
      .mockResolvedValueOnce(fixture.chunks)
      .mockResolvedValueOnce(fixture.refreshedChunks);

    await exportEvidencePack(CASE_ID, 'MH', '');

    expect(downloadedArchive).toBeInstanceOf(Blob);
    expect(downloadLink.download).toBe(`EvidencePack_${CASE_ID}.zip`);
    expect(downloadLink.click).toHaveBeenCalledOnce();
    expect(mocks.buildEvidencePdf).toHaveBeenCalledOnce();

    const pdfManifest = mocks.buildEvidencePdf.mock.calls[0][0];
    expect(mocks.buildEvidencePdf).toHaveBeenCalledWith(pdfManifest, 'MH', 'Device fallback');
    expect(pdfManifest.chunks[0].anchor).toEqual({
      status: 'ANCHORED',
      server_timestamp_ist: ANCHOR_TIME,
    });
    expect(pdfManifest.chunks[1].anchor).toEqual({
      status: 'PENDING',
      server_timestamp_ist: null,
    });

    if (!downloadedArchive) {
      throw new Error('Evidence Pack archive was not captured.');
    }
    const archive = await JSZip.loadAsync(new Uint8Array(await downloadedArchive.arrayBuffer()));
    const files = Object.keys(archive.files).filter(name => !archive.files[name].dir).sort();
    expect(files).toEqual([
      'BSA_Section63_Evidence_Pack.pdf',
      `evidence_${CASE_ID}.webm`,
      'manifest.json',
    ]);

    const archivedVideo = await archive.file(`evidence_${CASE_ID}.webm`)?.async('uint8array');
    const archivedManifest = await archive.file('manifest.json')?.async('string');
    const archivedPdf = await archive.file('BSA_Section63_Evidence_Pack.pdf')?.async('uint8array');
    expect(archivedVideo).toEqual(fixture.bytes);
    expect(archivedManifest).toBe(JSON.stringify(pdfManifest, null, 2));
    expect(archivedPdf).toEqual(new Uint8Array([37, 80, 68, 70]));
  });
});