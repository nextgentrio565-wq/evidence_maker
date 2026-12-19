'use client';

import type { ChunkMismatch, VerificationResult } from '../../lib/types';

interface HashValueProps {
  label: string;
  value: string;
}

function HashValue({ label, value }: HashValueProps) {
  return (
    <details>
      <summary>{label}: {value.slice(0, 8)}…{value.slice(-4)}</summary>
      <code>{value}</code>
    </details>
  );
}

function ChunkMismatchDetail({
  mismatch,
  anchorMismatch,
  showElapsed,
}: {
  mismatch: ChunkMismatch;
  anchorMismatch: boolean;
  showElapsed: boolean;
}) {
  return (
    <div className="mismatch-detail">
      {showElapsed && <p>{mismatch.wall_clock_ist_range}</p>}
      <HashValue label={anchorMismatch ? 'Pack chunk hash' : 'Expected chunk hash'} value={mismatch.expected_chunk_hash} />
      <HashValue label={anchorMismatch ? 'Anchor chunk hash' : 'Found chunk hash'} value={mismatch.found_chunk_hash} />
      <HashValue label="Expected chained hash" value={mismatch.expected_chained_hash} />
      <HashValue label={anchorMismatch ? 'Anchor chained hash' : 'Found chained hash'} value={mismatch.found_chained_hash} />
    </div>
  );
}

export default function MismatchDetail({
  result,
  imported = false,
  byteRange = null,
}: {
  result: VerificationResult;
  imported?: boolean;
  byteRange?: { start: number; end: number } | null;
}) {
  const mismatch = result.failure?.first_mismatch ?? null;
  const anchorMismatch = result.failure?.kind === 'ANCHOR_MISMATCH';
  const failureKind = result.failure?.kind;

  return (
    <div className="mismatch-detail">
      {failureKind === 'CHUNK_HASH_MISMATCH' && mismatch && (
        <p>{imported && byteRange
          ? `Chunk ${mismatch.index + 1} (bytes ${byteRange.start}–${byteRange.end}) does not match`
          : `Chunk ${mismatch.index + 1} (${mismatch.elapsed_range_label.replace('-', '–')} elapsed) does not match`}</p>
      )}
      {failureKind !== 'CHUNK_HASH_MISMATCH' && result.failure && (
        <p>{result.failure.message}</p>
      )}
      {mismatch && (
        <ChunkMismatchDetail
          mismatch={mismatch}
          anchorMismatch={anchorMismatch}
          showElapsed={!imported}
        />
      )}
      {result.failure?.whole_file && (
        <>
          <HashValue label="Expected file hash" value={result.failure.whole_file.expected} />
          <HashValue label="Found file hash" value={result.failure.whole_file.found} />
        </>
      )}
      <HashValue label="Found file SHA-256" value={result.found_file_hash} />
    </div>
  );
}
