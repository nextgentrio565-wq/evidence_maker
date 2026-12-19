'use client';

import { useState } from 'react';
import type { ChunkRow } from '../../lib/types';

interface HashChainProps {
  chunks: ChunkRow[];
}

export default function HashChain({ chunks }: HashChainProps) {
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const selectedChunk = selectedIndex === null ? undefined : chunks[selectedIndex];

  return (
    <section aria-label="Hash chain">
      <div style={{ overflowX: 'auto', whiteSpace: 'nowrap' }}>
        {chunks.map((chunk, index) => (
          <span key={chunk.chunk_index}>
            {index > 0 && <span aria-hidden="true"> → </span>}
            <button
              type="button"
              aria-label={`Chunk ${index + 1}`}
              aria-pressed={selectedIndex === index}
              onClick={() => setSelectedIndex(index)}
              style={{ minWidth: 48, minHeight: 48 }}
            >
              🔒
            </button>
          </span>
        ))}
      </div>
      {selectedChunk && (
        <p role="status">
          Chunk {selectedChunk.chunk_index + 1}: {selectedChunk.chunk_hash.slice(0, 8)}…{selectedChunk.chunk_hash.slice(-4)}
        </p>
      )}
    </section>
  );
}