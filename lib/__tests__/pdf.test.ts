import { describe, expect, it } from 'vitest';
import { buildEvidencePdf } from '../pdf';
import type { StateCode } from '../state-config';
import type { CaseManifest, ManifestChunk } from '../types';

const START = '2024-01-02T03:04:05.000Z';
const ANCHOR_TIME = '2024-01-02T08:34:06.000+05:30';
const FOOTER = 'Prepared to assist compliance with BSA 2023 s.63. Admissibility is decided solely by the court.';

function hashFor(index: number, chained: boolean): string {
  const nibble = ((index + (chained ? 8 : 0)) % 16).toString(16);
  return nibble.repeat(64);
}

function manifestFor(chunkCount: number, suffix = ''): CaseManifest {
  const chunks: ManifestChunk[] = Array.from({ length: chunkCount }, (_, index) => ({
    index,
    offset_bytes: index * 10,
    size_bytes: 10,
    elapsed_ms_start: index * 5000,
    elapsed_ms_end: (index + 1) * 5000,
    sealed_at: START,
    chunk_hash: hashFor(index, false),
    chained_hash: hashFor(index, true),
    gps: null,
    anchor: { status: index % 2 === 0 ? 'ANCHORED' : 'PENDING', server_timestamp_ist: index % 2 === 0 ? ANCHOR_TIME : null },
  }));

  return {
    manifest_version: 1,
    hash_spec_id: 'TEW-HASH-v1',
    app_version: '1.0.0',
    case_id: `123e4567-e89b-42d3-a456-42661417400${suffix || '0'}`,
    start_timestamp: START,
    end_timestamp: '2024-01-02T03:04:15.000Z',
    duration_ms: chunkCount * 5000,
    timeslice_ms: 5000,
    mime_type: 'video/webm',
    video_filename: 'evidence_test.webm',
    video_size_bytes: chunkCount * 10,
    final_file_hash: 'f'.repeat(64),
    chain_head: chunks[chunks.length - 1].chained_hash,
    chunk_count: chunkCount,
    chunks,
    device: { device_type: 'Mobile/Browser', user_agent: 'test', make_model: 'test model' },
    gps_start: null,
  };
}

function pdfSource(bytes: Uint8Array): string {
  return new TextDecoder('latin1').decode(bytes);
}

interface PdfObject {
  id: string;
  body: string;
}

function pdfObjects(source: string): PdfObject[] {
  return [...source.matchAll(/(?:^|\n)(\d+) 0 obj\r?\n([\s\S]*?)\r?\nendobj/g)].map(match => ({
    id: match[1],
    body: match[2],
  }));
}

function pageStreams(bytes: Uint8Array): string[] {
  const objects = pdfObjects(pdfSource(bytes));
  const pageObjects = objects.filter(object => /\/Type\s*\/Page\b/.test(object.body));
  return pageObjects.map(page => {
    const contentId = page.body.match(/\/Contents\s+(\d+)\s+0\s+R/)?.[1];
    const contentObject = objects.find(object => object.id === contentId);
    const stream = contentObject?.body.match(/stream\r?\n([\s\S]*?)\r?\nendstream/)?.[1];
    if (stream === undefined) {
      throw new Error('PDF page content stream was not found');
    }
    return stream;
  });
}

function pageCount(bytes: Uint8Array): number {
  return pdfObjects(pdfSource(bytes)).filter(object => /\/Type\s*\/Page\b/.test(object.body)).length;
}

describe('buildEvidencePdf', () => {
  it('creates a three-page PDF with full hashes and a footer on every page', async () => {
    const manifest = manifestFor(2);
    const bytes = await buildEvidencePdf(manifest, 'DL', 'Nokia XR21');
    const source = pdfSource(bytes);
    const streams = pageStreams(bytes);

    expect(pageCount(bytes)).toBe(3);
    expect(streams).toHaveLength(3);
    for (const stream of streams) {
      expect(stream).toContain(FOOTER);
    }
    expect(source).toContain(manifest.final_file_hash);
    for (const chunk of manifest.chunks) {
      expect(source).toContain(chunk.chunk_hash);
      expect(source).toContain(chunk.chained_hash);
    }
    expect(streams[1]).toContain('Nokia XR21');
    expect(streams[1]).toContain('Date, time, GPS and device are reported by the recording device and are not independently verified.');
  });

  it('contains no banned phrase or empty-value artifacts in page text', async () => {
    const bytes = await buildEvidencePdf(manifestFor(2), 'DL', 'Pixel 8 Pro');
    const text = pageStreams(bytes).join('\n');
    const bannedPhrases = [
      'court-proof',
      'legally valid',
      'guaranteed admissible',
      'certified by law',
    ];
    const placeholder = 'Verify ' + 'before use';

    for (const phrase of bannedPhrases) {
      expect(text.toLowerCase()).not.toContain(phrase);
    }
    for (const emptyArtifact of ['undefined', 'null', 'NaN', placeholder]) {
      expect(text).not.toContain(emptyArtifact);
    }
  });

  it('identifies imported media on Page 2', async () => {
    const manifest = manifestFor(1);
    manifest.capture_source = 'IMPORTED';
    const pages = pageStreams(await buildEvidencePdf(manifest, 'DL', ''));

    expect(pages[1]).toContain(
      'Imported from existing storage — integrity is proven since sealing, not original capture.',
    );
  });

  it('changes only the cover page when the state changes', async () => {
    const manifest = manifestFor(2);
    const delhi = await buildEvidencePdf(manifest, 'DL', 'Nokia XR21');
    const maharashtra = await buildEvidencePdf(manifest, 'MH', 'Nokia XR21');
    const delhiPages = pageStreams(delhi);
    const maharashtraPages = pageStreams(maharashtra);

    expect(delhiPages[0]).not.toBe(maharashtraPages[0]);
    expect(delhiPages[1]).toBe(maharashtraPages[1]);
    expect(delhiPages[2]).toBe(maharashtraPages[2]);
  });

  it('keeps the blank Part B constant across different evidence inputs', async () => {
    const first = await buildEvidencePdf(manifestFor(2), 'DL', 'Nokia XR21');
    const secondManifest = manifestFor(2, '1');
    secondManifest.final_file_hash = 'e'.repeat(64);
    const second = await buildEvidencePdf(secondManifest, 'KA', 'Samsung Galaxy S24');
    const firstReport = pageStreams(first)[2];
    const secondReport = pageStreams(second)[2];
    const partBStart = firstReport.indexOf('(Expert) Tj');
    const secondPartBStart = secondReport.indexOf('(Expert) Tj');

    expect(partBStart).toBeGreaterThanOrEqual(0);
    expect(secondPartBStart).toBeGreaterThanOrEqual(0);
    expect(firstReport.slice(partBStart)).toBe(secondReport.slice(secondPartBStart));
    expect(firstReport).toContain('(Hash value:) Tj');
    expect(firstReport).toContain('(Hash algorithm:) Tj');
    expect(firstReport).toContain('(Device particulars:) Tj');
    expect(firstReport).toContain('(Hash method used:) Tj');
    expect(firstReport).toContain('(Declaration:) Tj');
  });

  it('keeps the report at three pages through 10 chunks, then spills in 10-chunk batches', async () => {
    // The first report page holds 10 rows: 10 chunks = 3 PDF pages, 11 = 4, and 25 = 5.
    const cases: Array<[number, number]> = [[10, 3], [11, 4], [25, 5]];
    for (const [chunkCount, expectedPages] of cases) {
      const bytes = await buildEvidencePdf(manifestFor(chunkCount), 'DL', 'Nokia XR21');
      expect(pageCount(bytes)).toBe(expectedPages);
    }
  });

  it('uses the exact two-line court header for all supported states', async () => {
    const states: Array<[StateCode, string, string]> = [
      ['DL', 'IN THE HIGH COURT OF DELHI', 'IN THE COURT OF ______, DELHI'],
      ['MH', 'IN THE HIGH COURT OF JUDICATURE AT BOMBAY', 'IN THE COURT OF ______, MAHARASHTRA'],
      ['KA', 'IN THE HIGH COURT OF KARNATAKA', 'IN THE COURT OF ______, KARNATAKA'],
      ['MP', 'IN THE HIGH COURT OF MADHYA PRADESH', 'IN THE COURT OF ______, MADHYA PRADESH'],
    ];

    for (const [state, line1, line2] of states) {
      const cover = pageStreams(await buildEvidencePdf(manifestFor(2), state, 'Nokia XR21'))[0];
      expect(cover).toContain(line1);
      expect(cover).toContain(line2);
    }
  });
});