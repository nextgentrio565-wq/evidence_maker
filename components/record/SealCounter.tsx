'use client';

interface SealCounterProps {
  count: number;
}

export default function SealCounter({ count }: SealCounterProps) {
  return <p className="seal-counter">Pieces sealed: {count} ✔</p>;
}
