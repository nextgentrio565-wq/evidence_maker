'use client';

interface SealCounterProps {
  count: number;
}

export default function SealCounter({ count }: SealCounterProps) {
  return <p>Pieces sealed: {count} ✔</p>;
}
