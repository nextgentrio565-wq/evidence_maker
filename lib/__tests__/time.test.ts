import { describe, expect, it } from 'vitest';
import { formatElapsed, formatIst, formatIst12, formatIstDate, toIstIso } from '../time';

describe('IST time helpers', () => {
  const timestamp = '2026-12-14T10:30:05.000Z';

  it('formats time and date in Asia/Kolkata', () => {
    expect(formatIst(timestamp)).toBe('16:00:05');
    expect(formatIstDate(timestamp)).toBe('14/12/2026');
    expect(formatIst12(timestamp)).toBe('4:00 PM');
  });

  it('formats elapsed time as mm:ss', () => {
    expect(formatElapsed(125_000)).toBe('02:05');
  });

  it('serializes the shifted instant with the IST offset', () => {
    expect(toIstIso(Date.parse(timestamp))).toBe('2026-12-14T16:00:05.000+05:30');
  });
});
