'use client';

import type { VerificationResult } from '../../lib/types';
import MismatchDetail from './MismatchDetail';

const RESULT_NOTE = 'Authentic means this file is byte-identical to what was sealed. It does not mean the content is true or admissible.';

interface VerdictCardProps {
  result: VerificationResult;
  authenticTitle: string;
  alteredTitle: string;
  imported?: boolean;
  mismatchByteRange?: { start: number; end: number } | null;
}

export default function VerdictCard({
  result,
  authenticTitle,
  alteredTitle,
  imported = false,
  mismatchByteRange = null,
}: VerdictCardProps) {
  const authentic = result.verdict === 'AUTHENTIC';

  return (
    <section
      className={`verdict-card ${authentic ? 'authentic' : 'altered'}`}
      aria-live="polite"
    >
      <h2>{authentic ? authenticTitle : alteredTitle}</h2>
      {authentic && result.time_source === 'DEVICE_CLOCK' && (
        <p>device clock, not independently anchored</p>
      )}
      {authentic && (
        <div className="mismatch-detail">
          <details>
            <summary>
              Found file SHA-256: {result.found_file_hash.slice(0, 8)}…{result.found_file_hash.slice(-4)}
            </summary>
            <code>{result.found_file_hash}</code>
          </details>
        </div>
      )}
      {!authentic && (
        <MismatchDetail result={result} imported={imported} byteRange={mismatchByteRange} />
      )}
      {result.anchor.status !== 'MATCH' && (
        <p>No independent time record matched this pack.</p>
      )}
      {result.anchor.status === 'PARTIAL' && (
        <p>{result.anchor.records_checked} of {result.checks.chunk_count_expected} chunks anchored</p>
      )}
      <p className="verdict-note">{RESULT_NOTE}</p>
      {imported && (
        <p>Imported from existing storage — integrity is proven since sealing, not original capture.</p>
      )}
    </section>
  );
}
