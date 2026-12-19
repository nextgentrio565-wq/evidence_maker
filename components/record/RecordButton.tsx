'use client';

interface RecordButtonProps {
  recording: boolean;
  busy: boolean;
  onClick(): void;
}

export default function RecordButton({ recording, busy, onClick }: RecordButtonProps) {
  return (
    <button
      type="button"
      className={`record-button${recording ? ' recording' : ''}`}
      onClick={onClick}
      disabled={busy}
    >
      {busy ? 'Please wait…' : recording ? 'Stop recording' : 'Start recording'}
    </button>
  );
}
