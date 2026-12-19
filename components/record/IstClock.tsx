'use client';

import { useEffect, useState } from 'react';
import { formatIst } from '../../lib/time';

export default function IstClock() {
  const [now, setNow] = useState<string | null>(null);

  useEffect(() => {
    const update = () => setNow(new Date().toISOString());
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, []);

  return <span>IST {now ? formatIst(now) : '--:--:--'}</span>;
}
