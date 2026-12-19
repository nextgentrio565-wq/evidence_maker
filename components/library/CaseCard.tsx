'use client';

import { formatElapsed, formatIst, formatIst12, formatIstDate } from '../../lib/time';
import type { CaseRow, ChunkRow } from '../../lib/types';
import HashChain from './HashChain';

interface CaseCardProps {
  row: CaseRow;
  chunks: ChunkRow[];
}

export default function CaseCard({ row, chunks }: CaseCardProps) {
  const hasPending = chunks.some(chunk => (
    chunk.anchor_status !== 'ANCHORED' || chunk.server_timestamp_ist === null
  ));
  const lastChunk = chunks[chunks.length - 1];
  const anchorTime = lastChunk?.server_timestamp_ist;

  return (
    <article className="case-card">
      <h2>{formatIstDate(row.start_timestamp)} at {formatIst(row.start_timestamp)} IST</h2>
      {row.capture_source === 'IMPORTED' && (
        <p>Imported from existing storage — integrity is proven since sealing, not original capture.</p>
      )}
      <dl className="case-meta">
        <div>
          <dt>Duration</dt>
          <dd>{formatElapsed(row.duration_ms)}</dd>
        </div>
        <div>
          <dt>Pieces sealed</dt>
          <dd>{row.chunk_count}</dd>
        </div>
      </dl>
      <HashChain chunks={chunks} />
      <p>
        {hasPending || !anchorTime
          ? 'Not yet anchored'
          : `Anchored at ${formatIst12(anchorTime)} IST`}
      </p>
      {hasPending && (
        <p role="status">Warning: some chunks are still waiting for an external timestamp record.</p>
      )}
    </article>
  );
}