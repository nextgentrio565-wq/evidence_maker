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
      onClick={onClick}
      disabled={busy}
      style={{ minHeight: 64, minWidth: 180 }}
    >
      {busy ? 'Please wait…' : recording ? 'Stop recording' : 'Start recording'}
    </button>
  );
}
