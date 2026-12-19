'use client';

import { useState } from 'react';
import DropZone from '../../components/verify/DropZone';
import VerdictCard from '../../components/verify/VerdictCard';
import { lookupAnchors } from '../../lib/anchor-client';
import { readEvidenceInput, verifyEvidence } from '../../lib/verify';
import { formatIst } from '../../lib/time';
import type { VerificationResult } from '../../lib/types';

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
      <h1 className="screen-heading">Verify Evidence</h1>
      <DropZone disabled={busy} onFiles={files => void handleFiles(files)} />
      {busy && <p role="status">Verifying locally…</p>}
      {inputError && <p className="input-error" role="alert">{inputError}</p>}
      {result && (
        <VerdictCard
          result={result}
          authenticTitle={`✅ Authentic — Unchanged since ${formatIst(result.unchanged_since_ist ?? '')} IST`}
          alteredTitle="❌ Altered — Hash mismatch detected"
        />
      )}
      {result && <p>Verification duration: {result.duration_ms} ms</p>}
    </main>
  );
}
