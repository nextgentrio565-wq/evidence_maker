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
      <div className="hash-chain">
        <div className="hash-chain-row">
        {chunks.map((chunk, index) => (
          <span key={chunk.chunk_index} className="hash-chain-row">
            {index > 0 && <span className="hash-arrow" aria-hidden="true">→</span>}
            <button
              type="button"
              className="hash-block"
              aria-label={`Chunk ${index + 1}`}
              aria-pressed={selectedIndex === index}
              onClick={() => setSelectedIndex(index)}
            >
              🔒
            </button>
          </span>
        ))}
        </div>
      </div>
      {selectedChunk && (
        <p className="hash-detail" role="status">
          Chunk {selectedChunk.chunk_index + 1}: {selectedChunk.chunk_hash.slice(0, 8)}…{selectedChunk.chunk_hash.slice(-4)}
        </p>
      )}
    </section>
  );
}