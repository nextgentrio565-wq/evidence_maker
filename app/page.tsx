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
    <main className="record-screen">
      <h1 className="screen-heading">Record</h1>
      <video className="camera-preview" ref={videoRef} muted playsInline autoPlay />
      <section className="record-controls" aria-label="Recording controls">
        {recording && <p className="recording-line"><span className="record-dot" />Recording</p>}
        <RecordButton recording={recording} busy={busy} onClick={() => void handleClick()} />
        <SealCounter count={count} />
        <p className="small-status"><IstClock /><span className="gps-dot">GPS</span></p>
        {message && <p className="input-error" role="status">{message}</p>}
      </section>
      <section>
        <div className={`anchor-banner ${Object.values(statuses).some(status => status === 'PENDING')
          ? 'pending'
          : Object.keys(statuses).length > 0 && Object.values(statuses).every(status => status === 'ANCHORED')
            ? 'anchored'
            : ''}`}>
          {Object.values(statuses).some(status => status === 'PENDING')
            ? 'Saved locally — will anchor when online'
            : Object.keys(statuses).length > 0 && Object.values(statuses).every(status => status === 'ANCHORED')
              ? 'Anchored ✔'
              : ' '}
        </div>
        <AnchorStatus statuses={Object.entries(statuses).map(([chunkIndex, status]) => ({
          chunkIndex: Number(chunkIndex),
          status,
        })).sort((a, b) => a.chunkIndex - b.chunkIndex)} />
      </section>
    </main>
  );
}
