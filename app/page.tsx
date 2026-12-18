'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import AnchorStatus from '../components/record/AnchorStatus';
import IstClock from '../components/record/IstClock';
import RecordButton from '../components/record/RecordButton';
import SealCounter from '../components/record/SealCounter';
import { startRetryLoop, type AnchorStatusUpdate } from '../lib/anchor-client';
import { Recorder } from '../lib/recorder';
import type { ChunkRow } from '../lib/types';

export default function Home() {
  const router = useRouter();
  const videoRef = useRef<HTMLVideoElement>(null);
  const recorderRef = useRef<Recorder | null>(null);
  const activeCaseId = useRef('');
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [count, setCount] = useState(0);
  const [statuses, setStatuses] = useState<Record<number, ChunkRow['anchor_status']>>({});
  const [message, setMessage] = useState('');

  const handleAnchorStatus = useCallback((update: AnchorStatusUpdate) => {
    if (update.caseId !== activeCaseId.current) {
      return;
    }
    setStatuses(current => ({ ...current, [update.chunkIndex]: update.status }));
  }, []);

  useEffect(() => startRetryLoop(
    handleAnchorStatus,
    error => setMessage(error.message),
  ), [handleAnchorStatus]);

  const handleStream = useCallback((stream: MediaStream | null) => {
    if (videoRef.current) {
      videoRef.current.srcObject = stream;
    }
  }, []);

  const handleClick = async () => {
    setMessage('');
    if (recording) {
      setBusy(true);
      try {
        await recorderRef.current?.stop();
      } catch (error) {
        setMessage(error instanceof Error ? error.message : 'Recording could not be finalized.');
      } finally {
        setBusy(false);
      }
      return;
    }

    setBusy(true);
    setCount(0);
    setStatuses({});
    const recorder = new Recorder({
      onCountChange: setCount,
      onAnchorStatus: handleAnchorStatus,
      onStream: handleStream,
      onError: setMessage,
      onFinalized: () => router.push('/library'),
    });
    recorderRef.current = recorder;
    try {
      await recorder.start();
      activeCaseId.current = recorder.caseIdentifier;
      setRecording(true);
    } catch {
      setRecording(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main>
      <h1>Record</h1>
      <video ref={videoRef} muted playsInline autoPlay />
      <RecordButton recording={recording} busy={busy} onClick={() => void handleClick()} />
      <SealCounter count={count} />
      <AnchorStatus statuses={Object.entries(statuses).map(([chunkIndex, status]) => ({
        chunkIndex: Number(chunkIndex),
        status,
      })).sort((a, b) => a.chunkIndex - b.chunkIndex)} />
      <IstClock />
      {message && <p role="status">{message}</p>}
    </main>
  );
}
