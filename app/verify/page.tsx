'use client';

import { useState } from 'react';
import DropZone from '../../components/verify/DropZone';
import { lookupAnchors } from '../../lib/anchor-client';
import {
  anchorStatusMessage,
  noIndependentAnchorMessage,
  readEvidenceInput,
  verifyEvidence,
} from '../../lib/verify';
import { formatIst } from '../../lib/time';
import type { ChunkMismatch, VerificationResult } from '../../lib/types';

const RESULT_NOTE = 'Authentic means this file is byte-identical to what was sealed. It does not mean the content is true or admissible.';

function HashValue({ label, value }: { label: string; value: string }) {
  return (
    <details>
      <summary>{label}: {value.slice(0, 8)}…{value.slice(-4)}</summary>
      <code>{value}</code>
    </details>
  );
}

function ChunkDetails({
  mismatch,
  anchorMismatch,
}: {
  mismatch: ChunkMismatch;
  anchorMismatch: boolean;
}) {
  return (
    <div>
      <p>{mismatch.wall_clock_ist_range}</p>
      <HashValue label={anchorMismatch ? 'Pack chunk hash' : 'Expected chunk hash'} value={mismatch.expected_chunk_hash} />
      <HashValue label={anchorMismatch ? 'Anchor chunk hash' : 'Found chunk hash'} value={mismatch.found_chunk_hash} />
      <HashValue label="Expected chained hash" value={mismatch.expected_chained_hash} />
      <HashValue label={anchorMismatch ? 'Anchor chained hash' : 'Found chained hash'} value={mismatch.found_chained_hash} />
    </div>
  );
}

function VerificationOutput({ result }: { result: VerificationResult }) {
  const mismatch = result.failure?.first_mismatch ?? null;
  const anchorMismatch = result.failure?.kind === 'ANCHOR_MISMATCH';
  return (
    <section aria-live="polite">
      <h2>
        {result.verdict === 'AUTHENTIC'
          ? `✅ Authentic — Unchanged since ${formatIst(result.unchanged_since_ist ?? '')} IST`
          : '❌ Altered — Hash mismatch detected'}
      </h2>
      {result.verdict === 'AUTHENTIC' && result.time_source === 'DEVICE_CLOCK'
        && <p>Device clock, not independently anchored.</p>}
      {result.failure && <p>{result.failure.message}</p>}
      {mismatch && <ChunkDetails mismatch={mismatch} anchorMismatch={anchorMismatch} />}
      {result.failure?.whole_file && (
        <div>
          <HashValue label="Expected file hash" value={result.failure.whole_file.expected} />
          <HashValue label="Found file hash" value={result.failure.whole_file.found} />
        </div>
      )}
      {anchorStatusMessage(result) && <p>{anchorStatusMessage(result)}</p>}
      {noIndependentAnchorMessage(result) && <p>{noIndependentAnchorMessage(result)}</p>}
      <HashValue label="Found file SHA-256" value={result.found_file_hash} />
      <p>{RESULT_NOTE}</p>
    </section>
  );
}

export default function VerifyPage() {
  const [busy, setBusy] = useState(false);
  const [inputError, setInputError] = useState('');
  const [result, setResult] = useState<VerificationResult | null>(null);

  const handleFiles = async (files: File[]) => {
    setInputError('');
    setResult(null);
    setBusy(true);
    try {
      const input = await readEvidenceInput(files);
      if (!input.ok) {
        setInputError(input.input_error);
        return;
      }
      const verification = await verifyEvidence(input.video, input.manifest, {
        lookupAnchors,
      });
      if (!verification.ok) {
        setInputError(verification.input_error);
        return;
      }
      setResult(verification.result);
    } catch (error) {
      setInputError(error instanceof Error
        ? `Verification could not be completed: ${error.message}`
        : 'Verification could not be completed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main>
      <h1>Verify Evidence</h1>
      <DropZone disabled={busy} onFiles={files => void handleFiles(files)} />
      {busy && <p role="status">Verifying locally…</p>}
      {inputError && <p role="alert">{inputError}</p>}
      {result && <VerificationOutput result={result} />}
      {result && <p>Verification duration: {result.duration_ms} ms</p>}
    </main>
  );
}
