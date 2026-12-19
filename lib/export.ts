import packageJson from '../package.json';
import JSZip from 'jszip';
import { buildEvidencePdf } from './pdf';
import { getChunksOrdered, listCases } from './storage';
import { validateManifest } from './verify';
import { sha256Hex } from './crypto';
import type { CaseManifest, CaseRow, ChunkRow } from './types';
import type { StateCode } from './state-config';

function extensionForMimeType(mimeType: string): string {
  const normalizedType = mimeType.toLowerCase().split(';')[0];
  const extensionByMimeType: Record<string, string> = {
    'video/webm': 'webm',
    'video/mp4': 'mp4',
    'video/quicktime': 'mov',
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
  };
  const extension = extensionByMimeType[normalizedType];
  if (!extension) {
    throw new Error('The stored media type cannot be exported.');
  }
  return extension;
}

function assertContiguousChunks(caseRow: CaseRow, chunks: ChunkRow[]): void {
  if (chunks.length === 0) {
    throw new Error('A completed case must contain at least one chunk.');
  }
  chunks.forEach((chunk, index) => {
    if (chunk.case_id !== caseRow.case_id || chunk.chunk_index !== index) {
      throw new Error('Chunk indexes are not contiguous or do not belong to this case.');
    }
  });
}

export async function buildManifest(
  caseRow: CaseRow,
  chunks: ChunkRow[],
  makeModel: string,
): Promise<CaseManifest> {
  if (caseRow.status !== 'COMPLETE'
    || caseRow.end_timestamp === null
    || caseRow.final_file_hash === null
    || caseRow.video_size_bytes === null) {
    throw new Error('Only completed cases can be exported.');
  }
  assertContiguousChunks(caseRow, chunks);

  const video = new Blob(chunks.map(chunk => chunk.blob), { type: caseRow.mime_type });
  const finalFileHash = await sha256Hex(await video.arrayBuffer());
  if (finalFileHash !== caseRow.final_file_hash
    || video.size !== caseRow.video_size_bytes
    || chunks.length !== caseRow.chunk_count
    || chunks.some(chunk => chunk.size_bytes !== chunk.blob.size)) {
    throw new Error('STORAGE_CORRUPTION: assembled video does not match the stored file hash.');
  }

  let offset = 0;
  const manifest: CaseManifest = {
    manifest_version: 1,
    hash_spec_id: 'TEW-HASH-v1',
    app_version: packageJson.version,
    case_id: caseRow.case_id,
    start_timestamp: caseRow.start_timestamp,
    end_timestamp: caseRow.end_timestamp,
    duration_ms: caseRow.duration_ms,
    timeslice_ms: 5000,
    mime_type: caseRow.mime_type,
    video_filename: `evidence_${caseRow.case_id}.${extensionForMimeType(caseRow.mime_type)}`,
    capture_source: caseRow.capture_source ?? 'LIVE',
    video_size_bytes: video.size,
    final_file_hash: finalFileHash,
    chain_head: chunks[chunks.length - 1].chained_hash,
    chunk_count: chunks.length,
    chunks: chunks.map(chunk => {
      const manifestChunk = {
        index: chunk.chunk_index,
        offset_bytes: offset,
        size_bytes: chunk.size_bytes,
        elapsed_ms_start: chunk.elapsed_ms_start,
        elapsed_ms_end: chunk.elapsed_ms_end,
        sealed_at: chunk.sealed_at,
        chunk_hash: chunk.chunk_hash,
        chained_hash: chunk.chained_hash,
        gps: chunk.gps,
        anchor: {
          status: chunk.anchor_status === 'ANCHORED' ? 'ANCHORED' as const : 'PENDING' as const,
          server_timestamp_ist: chunk.anchor_status === 'ANCHORED'
            ? chunk.server_timestamp_ist
            : null,
        },
      };
      offset += chunk.size_bytes;
      return manifestChunk;
    }),
    device: {
      ...caseRow.device,
      make_model: makeModel || caseRow.device.make_model,
    },
    gps_start: caseRow.gps_start,
  };
  const validationError = validateManifest(manifest);
  if (validationError) {
    throw new Error(`INVALID_MANIFEST: ${validationError}`);
  }
  return manifest;
}

export async function assembleVideo(caseId: string): Promise<Blob> {
  const [caseRow, chunks] = await Promise.all([
    listCases().then(cases => cases.find(row => row.case_id === caseId)),
    getChunksOrdered(caseId),
  ]);
  if (!caseRow || caseRow.status !== 'COMPLETE') {
    throw new Error('Completed case was not found.');
  }
  assertContiguousChunks(caseRow, chunks);
  return new Blob(chunks.map(chunk => chunk.blob), { type: caseRow.mime_type });
}

export async function exportEvidencePack(
  caseId: string,
  state: StateCode,
  makeModel: string,
): Promise<void> {
  const [cases, chunks] = await Promise.all([listCases(), getChunksOrdered(caseId)]);
  const caseRow = cases.find(row => row.case_id === caseId);
  if (!caseRow || caseRow.status !== 'COMPLETE') {
    throw new Error('Completed case was not found.');
  }

  const manifest = await buildManifest(caseRow, chunks, makeModel);
  const latestChunks = await getChunksOrdered(caseId);
  if (latestChunks.length !== manifest.chunks.length
    || latestChunks.some((chunk, index) => chunk.case_id !== caseId || chunk.chunk_index !== index)) {
    throw new Error('STORAGE_CORRUPTION: chunk indexes changed during export.');
  }

  manifest.chunks.forEach((manifestChunk, index) => {
    const chunk = latestChunks[index];
    const hasAnchor = chunk.anchor_status === 'ANCHORED'
      && chunk.server_timestamp_ist !== null;
    manifestChunk.anchor = {
      status: hasAnchor ? 'ANCHORED' : 'PENDING',
      server_timestamp_ist: hasAnchor ? chunk.server_timestamp_ist : null,
    };
  });

  const video = new Blob(chunks.map(chunk => chunk.blob), { type: caseRow.mime_type });
  const pdf = await buildEvidencePdf(manifest, state, manifest.device.make_model);
  const archive = new JSZip();
  archive.file(manifest.video_filename, video, { compression: 'STORE' });
  archive.file('manifest.json', JSON.stringify(manifest, null, 2));
  archive.file('BSA_Section63_Evidence_Pack.pdf', pdf, { compression: 'STORE' });

  const zipBlob = await archive.generateAsync({ type: 'blob', compression: 'STORE' });
  const objectUrl = URL.createObjectURL(zipBlob);
  const downloadLink = document.createElement('a');
  downloadLink.href = objectUrl;
  downloadLink.download = `EvidencePack_${caseId}.zip`;
  document.body.append(downloadLink);
  downloadLink.click();
  downloadLink.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}
