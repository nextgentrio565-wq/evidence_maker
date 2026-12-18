const enc = new TextEncoder();
const HEX64 = /^[0-9a-f]{64}$/;

export async function sha256Hex(data: Uint8Array | ArrayBuffer): Promise<string> {
  const buf = data instanceof Uint8Array
    ? new Uint8Array(data).buffer
    : data;
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

export function concatBytes(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

/** n = chunk index. For n===0, prev is ignored and caseId+startTs are used. */
export async function chainHash(
  n: number,
  chunkBytes: Uint8Array,
  caseId: string,
  startTimestamp: string,
  prevChainedHash: string | null,
): Promise<string> {
  const prev = prevChainedHash ?? '';
  if (n > 0 && !isHex64(prev)) {
    throw new Error('Previous chained hash must be lowercase HEX64');
  }
  const suffix = n === 0 ? enc.encode(caseId + startTimestamp) : enc.encode(prev);
  return sha256Hex(concatBytes(chunkBytes, suffix));
}

export const isHex64 = (s: string) => HEX64.test(s);
