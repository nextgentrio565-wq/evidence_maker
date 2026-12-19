'use client';

import { useState } from 'react';
import DropZone from '../../components/verify/DropZone';
import VerdictCard from '../../components/verify/VerdictCard';
import { lookupAnchors } from '../../lib/anchor-client';
import { authenticResultTitle, readEvidenceInput, verifyEvidence } from '../../lib/verify';
import type { VerificationResult } from '../../lib/types';

function importedMismatchRange(
  manifest: unknown,
  mismatchIndex: number | undefined,
): { imported: boolean; byteRange: { start: number; end: number } | null } {
  if (typeof manifest !== 'object' || manifest === null || !('capture_source' in manifest)
    || manifest.capture_source !== 'IMPORTED') {
    return { imported: false, byteRange: null };
  }
  if (!('chunks' in manifest) || !Array.isArray(manifest.chunks)
    || mismatchIndex === undefined) {
    return { imported: true, byteRange: null };
  }
  const chunk: unknown = manifest.chunks[mismatchIndex];
  if (typeof chunk !== 'object' || chunk === null
    || !('offset_bytes' in chunk) || !('size_bytes' in chunk)
    || typeof chunk.offset_bytes !== 'number' || typeof chunk.size_bytes !== 'number') {
    return { imported: true, byteRange: null };
  }
  return {
    imported: true,
    byteRange: {
      start: chunk.offset_bytes,
      end: chunk.offset_bytes + chunk.size_bytes - 1,
    },
  };
}

export default function VerifyPage() {
  const [busy, setBusy] = useState(false);
  const [inputError, setInputError] = useState('');
  const [result, setResult] = useState<VerificationResult | null>(null);
  const [imported, setImported] = useState(false);
  const [mismatchByteRange, setMismatchByteRange] = useState<{ start: number; end: number } | null>(null);

  const handleFiles = async (files: File[]) => {
    setInputError('');
    setResult(null);
    setImported(false);
    setMismatchByteRange(null);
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
      const metadata = importedMismatchRange(
        input.manifest,
        verification.result.failure?.first_mismatch?.index,
      );
      setImported(metadata.imported);
      setMismatchByteRange(metadata.byteRange);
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
          authenticTitle={authenticResultTitle(result)}
          alteredTitle="❌ Altered — Hash mismatch detected"
          imported={imported}
          mismatchByteRange={mismatchByteRange}
        />
      )}
      {result && <p>Verification duration: {result.duration_ms} ms</p>}
    </main>
  );
}
