'use client';

interface DropZoneProps {
  disabled: boolean;
  onFiles: (files: File[]) => void;
}

export default function DropZone({ disabled, onFiles }: DropZoneProps) {
  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (!disabled) {
      onFiles(Array.from(event.dataTransfer.files));
    }
  };

  return (
    <div
      className="drop-zone"
      onDragOver={event => event.preventDefault()}
      onDrop={handleDrop}
      aria-label="Evidence file selection"
    >
      <p>Drop an Evidence Pack ZIP, or select a video and manifest.json.</p>
      <label className="file-label">
        Choose files
        <input
          type="file"
          accept=".zip,.json,video/*"
          multiple
          disabled={disabled}
          onChange={event => {
            const files = Array.from(event.currentTarget.files ?? []);
            event.currentTarget.value = '';
            onFiles(files);
          }}
        />
      </label>
    </div>
  );
}
