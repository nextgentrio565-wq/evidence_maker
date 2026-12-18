import { describe, expect, it } from "vitest";
import { chainHash, concatBytes, isHex64, sha256Hex } from "../crypto";

const caseId = "3f2b8c1e-9a4d-4e7b-8c55-1a2b3c4d5e6f";
const startTimestamp = "2026-12-14T10:30:00.000Z";
const chunk0 = new TextEncoder().encode("hello-chunk-0");
const chunk1 = new TextEncoder().encode("hello-chunk-1");
const chainedHash0 = "5d34e7706ebd5705ab9552c21536f5e6cb12e3cc6b8afb036a4356b929de9101";

describe("TEW-HASH-v1 golden vectors", () => {
  it("matches all five golden vectors", async () => {
    expect(await sha256Hex(chunk0)).toBe(
      "6590ae2565a7d954503b02773a2f6ac947026439ae9106e4a965d32f8116b3e0",
    );
    expect(await sha256Hex(chunk1)).toBe(
      "31aff80fa7d18c04e2583a6e21f33c004d269c81b45327f3ddab47ecd8727879",
    );
    expect(await chainHash(0, chunk0, caseId, startTimestamp, null)).toBe(chainedHash0);
    expect(await chainHash(1, chunk1, caseId, startTimestamp, chainedHash0)).toBe(
      "12acd0502a6c558a059cc4df4844642abe399e7121ec87dc2762d6e018f0ef9f",
    );
    expect(await sha256Hex(concatBytes(chunk0, chunk1))).toBe(
      "55b97063883556aae38d004f9d605befa067daf9b11fc197a1bd076c375592ca",
    );
  });
});

describe("crypto helpers", () => {
  it("hashes a subarray view like a copy of that view", async () => {
    const backing = new Uint8Array([0, ...chunk0, 255]);
    const view = backing.subarray(1, backing.length - 1);

    expect(await sha256Hex(view)).toBe(await sha256Hex(new Uint8Array(view)));
    expect(await sha256Hex(view)).toBe(
      "6590ae2565a7d954503b02773a2f6ac947026439ae9106e4a965d32f8116b3e0",
    );
  });

  it("hashes empty input", async () => {
    expect(await sha256Hex(new Uint8Array())).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
  });

  it("rejects null and uppercase previous chained hashes", async () => {
    await expect(chainHash(1, chunk1, caseId, startTimestamp, null)).rejects.toThrow(
      "Previous chained hash must be lowercase HEX64",
    );
    await expect(
      chainHash(1, chunk1, caseId, startTimestamp, chainedHash0.toUpperCase()),
    ).rejects.toThrow("Previous chained hash must be lowercase HEX64");
  });

  it("hashes Blob bytes the same as the Uint8Array path", async () => {
    const blob = new Blob([chunk0, chunk1]);

    expect(await sha256Hex(await blob.arrayBuffer())).toBe(
      await sha256Hex(concatBytes(chunk0, chunk1)),
    );
  });

  it("uses the previous chained hash's 64-character UTF-8 hex string", async () => {
    const chainedHash1 = await chainHash(1, chunk1, caseId, startTimestamp, chainedHash0);
    const rawPreviousDigest = Uint8Array.from(
      { length: 32 },
      (_, index) => Number.parseInt(chainedHash0.slice(index * 2, index * 2 + 2), 16),
    );

    expect(chainedHash1).toBe(
      "12acd0502a6c558a059cc4df4844642abe399e7121ec87dc2762d6e018f0ef9f",
    );
    expect(chainedHash1).not.toBe(
      await sha256Hex(concatBytes(chunk1, rawPreviousDigest)),
    );
  });

  it("recognizes only lowercase 64-character hexadecimal strings", () => {
    expect(isHex64(chainedHash0)).toBe(true);
    expect(isHex64(chainedHash0.toUpperCase())).toBe(false);
    expect(isHex64("abc")).toBe(false);
  });
});
