'use client';

import type { ChunkRow } from '../../lib/types';

interface AnchorStatusProps {
  statuses: Array<{ chunkIndex: number; status: ChunkRow['anchor_status'] }>;
}

function labelFor(status: ChunkRow['anchor_status']): string {
  if (status === 'ANCHORED') {
    return 'Anchored ✔';
  }
  if (status === 'ANCHORING') {
    return 'Anchoring…';
  }
  return 'Saved locally — will anchor when online';
}

export default function AnchorStatus({ statuses }: AnchorStatusProps) {
  return (
    <ul className="anchor-list" aria-label="Chunk anchor status">
      {statuses.map(({ chunkIndex, status }) => (
        <li key={chunkIndex}>Chunk {chunkIndex + 1}: {labelFor(status)}</li>
      ))}
    </ul>
  );
}
