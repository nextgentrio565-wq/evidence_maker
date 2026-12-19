'use client';

import { useEffect, useState } from 'react';

const CHECKLIST_ITEMS = [
  "Copy, don't send. Copy the original video file and the Evidence Pack to a pen-drive using your phone's file manager or a computer.",
  'Never use WhatsApp, Telegram, or social media to share the original. They compress and re-encode video, which changes the hash and breaks verification.',
  'Don\'t edit, trim, filter, rename-convert, or "share to save". Hand over the pen-drive with files exactly as exported. Keep a second copy.',
] as const;

interface ExportChecklistProps {
  onCompleteChange: (complete: boolean) => void;
}

export default function ExportChecklist({ onCompleteChange }: ExportChecklistProps) {
  const [checked, setChecked] = useState<boolean[]>([false, false, false]);

  useEffect(() => {
    onCompleteChange(checked.every(Boolean));
  }, [checked, onCompleteChange]);

  const updateChecked = (itemIndex: number) => {
    setChecked(current => current.map((isChecked, index) => (
      index === itemIndex ? !isChecked : isChecked
    )));
  };

  return (
    <fieldset>
      <legend>Safe Pen-Drive Export Guide</legend>
      {CHECKLIST_ITEMS.map((item, index) => (
        <label key={item} style={{ display: 'block', minHeight: 48, padding: '8px 0' }}>
          <input
            type="checkbox"
            checked={checked[index] ?? false}
            onChange={() => updateChecked(index)}
          />{' '}
          {item}
        </label>
      ))}
      <p>Playback note: play the exported video in Chrome or VLC.</p>
    </fieldset>
  );
}