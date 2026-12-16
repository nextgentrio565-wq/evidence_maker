# docs/tasks.md — Evidence_maker (Tamper-Evident Witness)

**Source of truth:** `docs/specs.md` (what) and `docs/ARCHITECTURE.md` (how, byte-level). This file only sequences the work. If a task conflicts with either spec, the spec wins and this file gets fixed.  
**Plan:** 24 hours, 3 vertical slices. A demoable end-to-end loop (record → seal → anchor → verify green/red) exists by Hour 8.  
**Task format:** ID · path(s) · what · done when

## 0. Ground Rules (read before touching code)

- One hashing implementation: `lib/crypto.ts`. `grep -R "subtle.digest" lib app components` must return only `lib/crypto.ts`.
- Golden vectors pass before any UI work (docs/ARCHITECTURE.md §3.5). If they fail, stop.
- The only `fetch(` calls live in `lib/anchor-client.ts`. Check with `grep -Rn "fetch(" lib components app`. Audit requests with a body or cross-origin and search for `sendBeacon`, `XMLHttpRequest`, `WebSocket`, and `EventSource`.
- Anchor payload is exactly 5 fields. No GPS, UA, or video ever goes in a request.
- Exactly 3 screens (`/`, `/library`, `/verify`). No settings, onboarding, dashboards, or auth.
- Banned copy: `court-proof`, `legally valid`, `guaranteed admissible`, `certified by law`.
- UI shows 1-based chunk numbers; data is 0-based.
- Time ownership: Slice 1 is ugly on purpose. No styling before Hour 16 except what's needed to tap a button on a phone.

### Suggested split (adjust to team size)

| Role | Owns |
| --- | --- |
| A: Crypto/Verify | `crypto.ts`, `verify.ts`, tests, `/verify` |
| B: Capture | `recorder.ts`, `storage.ts`, `anchor-client.ts`, `/` |
| C: Backend + Export | `/api/anchor`, `export.ts`, `pdf.ts`, `state-config.ts` |
| D: UI/Demo (or AI agent in Slice 3) | `/library`, polish, demo pack, rehearsal |

With 1–2 people, work strictly in task-ID order.

**Dependencies to install (once, in S1-01)**

`next react react-dom typescript tailwindcss dexie jszip jspdf jspdf-autotable @supabase/supabase-js` plus dev: `vitest @vitest/coverage-v8 @types/node`.

## SLICE 1: Core Crypto Loop (Hours 0–8)

**Outcome:** Record on a phone, chunks are sealed and anchored live, a raw video plus `manifest.json` can be downloaded, and `/verify` shows GREEN for the original and RED for an edited file. Ugly UI. Real math.

### Hour 0–1: Scaffold

- [ ] **S1-01 · Scaffold**  
  `package.json`, `tsconfig.json`, `tailwind.config.ts`, `app/layout.tsx`, `vitest.config.ts`  
  `npx create-next-app@latest tamper-evident-witness --ts --tailwind --app --no-src-dir`, install the deps above, add the `"test": "vitest run"` script.  
  Done when: `npm run dev` serves `/`, and `npm test` runs with 0 tests without error.
- [ ] **S1-02 · Types**  
  `lib/types.ts`  
  Copy verbatim from docs/ARCHITECTURE.md §5 (`Hex64`, `GpsFix`, `ManifestChunk`, `CaseManifest`, `AnchorRequest`/`Response`/`Error`/`Record`/`LookupResponse`, `Verdict`, `FailureKind`, `ChunkMismatch`, `VerificationResult`) and §7 (`CaseRow`, `ChunkRow`).  
  Done when: `npx tsc --noEmit` is clean.
- [ ] **S1-03 · Deploy early**  
  Vercel project plus a Supabase project. Create `supabase/schema.sql` (the `docs/ARCHITECTURE.md` §6.2 `anchors` table) and run it. Add `.env.local` with `SUPABASE_URL` and `SUPABASE_SERVICE_KEY`. A preview may be used for early smoke tests, but the demo must use the production Vercel alias, not a URL behind Vercel Authentication. Set the function region to Mumbai, pre-warm `GET /api/anchor`, and confirm the Supabase free-tier project is not paused. Done when: a blank deployed page loads over HTTPS on the demo phone.

### Hour 1–2: Crypto lock (blocking, nothing else merges first)

- [ ] **S1-04 · `lib/crypto.ts`**  
  Paste the §3.4 reference implementation exactly (`sha256Hex`, `concatBytes`, `chainHash`, `isHex64`).
- [ ] **S1-05 · `lib/__tests__/crypto.test.ts`**  
  Assert all 5 golden vectors from §3.5 unchanged. Test a subarray view against its copied bytes, empty input, `chainHash` throws for null and uppercase previous hashes, Blob path against Uint8Array path, and that `chainHash(1, …)` uses the 64-char hex string of `H_0`, not raw bytes.  
  Done when: `npm test -- crypto` is green. If any vector differs, stop and fix before anything else.

### Hour 2–3: Anchor service

- [ ] **S1-06 · `lib/time.ts`**  
  `formatIst(iso)` → `HH:MM:SS` via `Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hourCycle: 'h23' })`. Also `formatIstDate` (`DD/MM/YYYY`), `formatIst12(iso)` (e.g. `4:32 PM`), `formatElapsed(ms)` → `mm:ss`, and `toIstIso(ms) = new Date(ms + 19800000).toISOString().replace('Z', '+05:30')`.
- [ ] **S1-07 · `app/api/anchor/route.ts`**  
  POST:
  - `await req.text()`, then `Buffer.byteLength(text, 'utf8') <= 1024`; otherwise return 413. Content-Type must start with `application/json`, allowing parameters.
  - Validate exactly the 5 keys; an extra key gives `400 UNKNOWN_FIELD`.
  - Require a non-null plain object (not array); validate lowercase UUID, numeric integer `chunk_index` 0–100000, lowercase `HEX64` hashes, and a valid ISO timestamp (format, finite `Date.parse`, and reject impossible calendar dates).
  - Server generates `server_timestamp_ist` via `toIstIso(Date.now())`.
  - Insert with primary key `(case_id, chunk_index)`. A same-payload repeat returns `200 DUPLICATE` with the original timestamp. Different hashes for an existing key return `409 CONFLICT`.
  - Best-effort in-memory rate limit of 60 req/min per IP (not a security control). HTTP 429 is retryable on the client. Never log bodies beyond `case_id` and `chunk_index`.
  - GET `?case_id=`: return `AnchorLookupResponse`, sorted by `chunk_index` asc, `[]` if unknown.
- [ ] **S1-08 · `lib/anchor-store.ts` (called only by the route)**  
  Supabase implementation. Dev fallback: if `SUPABASE_URL` is unset, use an in-process `Map`. This is acceptable for local dev only and is never the production path.  
  Done when (gate for S1-07):

```bash
curl -s -X POST localhost:3000/api/anchor -H 'content-type: application/json' \
 -d '{"case_id":"3f2b8c1e-9a4d-4e7b-8c55-1a2b3c4d5e6f","chunk_index":0,"chunk_hash":"'$(printf 'a%.0s' {1..64})'","chained_hash":"'$(printf 'b%.0s' {1..64})'","timestamp":"2026-12-14T10:30:05.000Z"}'
# → {"ok":true,"status":"ANCHORED",...,"server_timestamp_ist":"...+05:30"}
# repeat → DUPLICATE with same timestamp; add "gps":1 → 400 UNKNOWN_FIELD; change chunk_hash → 409 CONFLICT
curl -s 'localhost:3000/api/anchor?case_id=3f2b8c1e-9a4d-4e7b-8c55-1a2b3c4d5e6f'
```

### Hour 3–6: Capture (Screen 1)

- [ ] **S1-09 · `lib/storage.ts`, `lib/device.ts`**  
  Dexie DB `tew` with the §7 schema (`cases: 'case_id, created_at, status'`, `chunks: '[case_id+chunk_index], case_id, anchor_status'`). Helpers: `createCase`, `putChunk`, `getChunksOrdered(case_id)`, `finalizeCase`, `updateChunkAnchor`, `listCases()` (newest first), `getPendingChunks()`. Implement `captureDevice()` in `lib/device.ts`: try `navigator.userAgentData?.getHighEntropyValues(['model'])`; if unavailable, rejected, or empty, return `''`. Do not parse the reduced User-Agent model.
- [ ] **S1-10 · `lib/anchor-client.ts`**  
  `anchorChunk(row)`: POST the 5 fields only, built by an explicit picker (never spread the row). Sets `ANCHORING`, then on success `ANCHORED` plus `server_timestamp_ist`. `DUPLICATE` counts as success. `CONFLICT` is surfaced as an error.  
  `lookupAnchors(case_id, timeoutMs = 2000)` for the Verifier. Register the online listener only inside `startRetryLoop()`, never at module import.  
  Retry with backoff 1/2/4… capped at 30 s, plus on the `online` event and on app load via `retryPending()`. HTTP 429 is retryable.
- [ ] **S1-11 · `lib/recorder.ts`**  
  `MIME_FALLBACK_ORDER` and `TIMESLICE_MS` exactly as §2.1. If no type is supported, show `This browser cannot record. Use Chrome or Safari 14.1+.` and abort.  
  `Recorder` class with a serial sealing queue (§2.4). Order inside `seal()`: hash → write chunk to IndexedDB → bump the UI counter → enqueue the anchor.  
  On first Start, best-effort `await navigator.storage?.persist?.()` inside `try/catch`. Call `getUserMedia({ video: { facingMode: 'environment' }, audio: true })`, GPS in parallel (5 s timeout, failure gives `gps = null`), `case_id = crypto.randomUUID()`, `device = captureDevice()`, then `start_timestamp = new Date().toISOString()` immediately before `recorder.start(5000)`. Set `t0 = performance.now()` just before start; derive each `elapsed_ms_end = round(e.timeStamp - t0)` and the next start from the previous end. Request wake lock in try/catch; microphone denial gets an inline permission message.
  Ignore `size === 0` blobs. Stop calls `recorder.stop()`, awaits a promise resolved by the `stop` event (after final `dataavailable` queues the tail), then drains the serial queue. Route `onerror` and unplanned `stop` through the same finalize path and stop all media tracks. Assemble `new Blob(chunksInOrder, { type: mime })`, compute `final_file_hash`, and finalize the `CaseRow`.
- [ ] **S1-12 · Screen 1, barebones**  
  `app/page.tsx`, `components/record/RecordButton.tsx`, `SealCounter.tsx`, `AnchorStatus.tsx`, `IstClock.tsx`  
  A `<video muted playsInline>` preview, one big Start/Stop button, `Pieces sealed: N ✔`, per-chunk anchor text (`Anchoring…` / `Anchored ✔` / `Saved locally — will anchor when online`), and an IST clock line. No styling yet. On Stop, `router.push('/library')`.  
  Done when: an about 8 s recording yields 2 chunks; about 11 s yields 3, and rows appear in Supabase.

### Hour 6–7: Minimal export (so Verify has something real to eat)

- [ ] **S1-13 · `lib/export.ts` (partial)**  
  Pure function `buildManifest(caseRow, chunks, makeModel)` per docs/ARCHITECTURE.md §8 steps 1–4: contiguous-index assert, assemble the blob, recompute the file hash and compare to the stored one (abort with `STORAGE_CORRUPTION`), compute offsets, set `device.make_model = makeModel || caseRow.device.make_model`, and run manifest self-validation. No `state?` parameter. It never imports or calls Dexie (`lib/storage.ts`); Node tests need no `fake-indexeddb`. Export `assembleVideo(case_id)`. The ZIP and PDF come in Slice 2.
- [ ] **S1-14 · `app/library/page.tsx` (throwaway placeholder)**  
  List cases from `listCases()`. Per case, two plain links: Download video (`evidence_<case_id>.<ext>`) and Download `manifest.json`.  
  Done when: both files download and the video plays.

### Hour 5–8 (Role A, in parallel with capture): Verifier

- [ ] **S1-15 · `lib/verify.ts`**  
  Implement docs/ARCHITECTURE.md §4 exactly with signature `verifyEvidence(video: ArrayBuffer, manifest: unknown, deps?: { lookupAnchors?: (id: string, ms: number) => Promise<AnchorLookupResponse | null> }): Promise<{ ok: false; input_error: string } | { ok: true; result: VerificationResult }>`. It is pure and never imports or calls Dexie (`lib/storage.ts`); Node Vitest tests need no `fake-indexeddb`.
  - Manifest validation (§5.1) returns input errors, not verdicts.
  - Whole-file hash plus the chunk pass (`L === S`), the boundary-truncation pass (`L < S`) and the extra-bytes case (`L > S`).
  - The chain is recomputed from the found bytes, never from manifest values.
  - Start anchor lookup in parallel at step 1 with a 2 s timeout via `lookupAnchors`; encode GET `case_id` using `encodeURIComponent`.
  - Verdict precedence `CHUNK_COUNT_MISMATCH > CHUNK_HASH_MISMATCH > WHOLE_FILE_MISMATCH > ANCHOR_MISMATCH`.
  - `unchanged_since_ist` from the last anchor's `server_timestamp_ist`, else `manifest.end_timestamp` labelled `DEVICE_CLOCK`.
  - Return input errors in the declared input_error shape; otherwise return `VerificationResult` including `found_file_hash` and `duration_ms`.
- [ ] **S1-16 · `lib/__tests__/verify.test.ts`**  
  Build synthetic cases in memory (real `chainHash`, no Dexie/fake-indexeddb) and implement the full §11-C tamper matrix. Also test fresh-case forgery -> AUTHENTIC/NOT_FOUND/DEVICE_CLOCK/sub-line; extra anchor index and squatted pending index; ZIP with two videos input error; invalid/nonpositive/fractional size, invalid offset, uppercase hash, invalid UUID/timestamp; 0-byte file; N=1 truncation; duplicate-chunk file; flip in last chunk; boundary truncation plus earlier flip -> CHUNK_COUNT_MISMATCH precedence; bounded lookup timeout; PARTIAL text `k of N chunks anchored`. The "must never false-green" rows come first.
  Done when: `npm test` is green for every row.
- [ ] **S1-17 · `app/verify/page.tsx` + `components/verify/DropZone.tsx` (barebones)**  
  Accept a ZIP only when exactly one video entry basename matches `manifest.video_filename` (ignore `__MACOSX/` and directories), or exactly one `.json` plus one other file. Show input errors inline. Show fixed strings from docs/ARCHITECTURE.md §4, including the mandatory non-MATCH anchor sub-line, `k of N chunks anchored` for PARTIAL, and fixed mismatch messages. No upload; the file goes through `File.arrayBuffer()` only.

### ✅ SLICE 1 VERIFICATION GATE (Hour 8, do not proceed until all pass)

**Automated**

```bash
npm test                      # crypto golden vectors + full tamper matrix: all green
npx tsc --noEmit              # clean
grep -Rn "subtle.digest" lib app components     # only lib/crypto.ts
grep -Rn "fetch(" lib components app            # only lib/anchor-client.ts
```

**Manual, on the real phone over the deployed HTTPS URL**

1. Open `/`, tap Start, grant permissions, record about 8 s, then Stop. Expect `Pieces sealed: 2 ✔`. Chunks are listed, and Supabase `anchors` has the rows for this `case_id`.
2. On `/library`, download the video and `manifest.json`. The video plays.
3. On `/verify`, drop video + manifest → `✅ Authentic — Unchanged since …` in under 3 s.
4. Flip one byte in the video with a hex editor (or `printf '\x00' | dd of=file bs=1 seek=100000 conv=notrunc`). Drop it → `❌ Altered`, with the failing chunk named.
5. Audit requests with a body or cross-origin during steps 1–4 and grep the codebase for `sendBeacon|XMLHttpRequest|WebSocket|EventSource`. Anchor bodies are under 1 KB; no video bytes anywhere.

**Cut line:** if the gate isn't met by Hour 9, drop everything in Slice 3 except the tamper checklist and backup pack.

## SLICE 2: Legal & Citizen UX Layer (Hours 8–16)

**Outcome:** The full citizen flow: record, review the case with a visual hash chain, tick the pen-drive checklist, pick a state, export a ZIP with a 3-page PDF whose hash matches the Verifier.

### Hour 8–10: State config + PDF foundations (Role C)

- [ ] **S2-01 · `lib/state-config.ts`**  
  `StateCode`, `StateConfig`, `NATIONAL_HELPLINES` (181, 112, 1930) and `STATE_CONFIG` for `DL | MH | KA | MP` with the exact header strings from docs/specs.md §4. Default `DL`.  
  Human pre-flight before Prompt 5: verify each state cyber-cell value from an official source and obtain exact statutory Schedule wording from the Gazette. Paste the four verified values with official source URLs and the human-supplied statutory text into Prompt 5. If any state's value is unverified, omit that state's cyber-cell line and print national helplines only. Never add TODOs or placeholder text; Copilot must not invent or paraphrase statutory text.
- [ ] **S2-02 · `lib/pdf.ts`: skeleton + footer**  
  `buildEvidencePdf(manifest, state, makeModel): Promise<Uint8Array>`. A4 portrait, jsPDF + jspdf-autotable, initialized with `new jsPDF({ compress: false })` so `pdf.test.ts` can reliably inspect text in the returned `Uint8Array`. Add the footer loop over all pages (verbatim string from docs/specs.md §1) last.
- [ ] **S2-03 · `lib/pdf.ts`: Page 1 (cover)**  
  Label `Cover sheet (template, not a court form)`. State cause-title header (two lines), blank Case/FIR No., Petitioner/Complainant, Respondent/Accused lines, the title `ELECTRONIC EVIDENCE — CERTIFICATE UNDER SECTION 63(4)(c), BSA 2023`, national helplines, and only a human-verified state cyber-cell line. Omit unverified state lines. Only this page reads `STATE_CONFIG`.
- [ ] **S2-04 · `lib/pdf.ts`: Page 2 (Part A)**  
  Caption `To be filled by the Party`. Auto-fill from the manifest only: Device Type, Make/Model, SHA-256 (= `manifest.final_file_hash`), algorithm, Date (`DD/MM/YYYY` IST), Time (`HH:MM:SS` IST, from `start_timestamp`), GPS (`gps_start` or `Not captured`), and the notice `Date, time, GPS and device are reported by the recording device and are not independently verified.` Use exact human-supplied statutory Schedule wording as constants; Copilot must never invent or paraphrase it. Blank hand-fill lines: Name, Father's/Spouse's Name, Address, IMEI/Serial No., Signature, Place, Date of signing.
- [ ] **S2-05 · `lib/pdf.ts`: Page 3 (log + Part B)**  
  Heading: `Hash Report (enclosure)`. Top half: autotable with `#`, `Time range (elapsed)`, full 64-character `Chunk SHA-256`, full 64-character `Chained SHA-256`, `Anchored (Y/N + IST time)`. Three pages for typical demo recordings (<=10 chunks); spills cleanly beyond that.  
  Under the table, the required anchor disclaimer (docs/ARCHITECTURE.md §9): "Anchor times are entries in an external timestamp record kept on a third-party service. They are not issued by a notary or a trusted timestamping authority."  
  Bottom half: Part B captioned `Expert`, fully blank (expert name, designation, qualification, blank Hash value, blank Hash algorithm, blank Device particulars, hash method used, declaration, signature lines). No auto-fill.
- [ ] **S2-06 · `lib/__tests__/pdf.test.ts`**  
  Assert exactly 3 pages for a 2-chunk manifest; footer on every page; no banned phrases or `undefined`/`null`/`NaN`/the known placeholder string; every 64-character hash is present; Part B is constant across inputs; Page 2 notice is present; Pages 2–3 identical across states and Page 1 differs. Document/test 10-, 11-, and 25-chunk behavior, including 3 pages for <=10 typical chunks and clean spillover. Include Latin-only make_model handling.  
  Done when: `npm test -- pdf` is green.

### Hour 10–12: Export pipeline (Role C)

- [ ] **S2-07 · `lib/export.ts`: finish**  
  `exportEvidencePack(case_id, state, makeModel)`: build the manifest (S1-13), refresh anchor info from IndexedDB, build the PDF from the same manifest object, then JSZip with `compression: 'STORE'` and these entries:
  - `evidence_<case_id>.<ext>`: the exact assembled blob bytes.
  - `manifest.json`: `JSON.stringify(m, null, 2)`.
  - `BSA_Section63_Evidence_Pack.pdf`.  
  Download as `EvidencePack_<case_id>.zip`. Zero network calls.
- [ ] **S2-08 · Removed**  
  `lib/device.ts` and `captureDevice()` are implemented in S1-09 so the device model is available when the CaseRow is created.

### Hour 10–14: Screen 2 (Role D)

- [ ] **S2-09 · `components/library/HashChain.tsx`**  
  One 🔒 block per chunk joined with `→`. Tap shows `Chunk {i+1}` plus the truncated hash (`abcd1234…ef56`). Horizontally scrollable for long cases.
- [ ] **S2-10 · `components/library/CaseCard.tsx`**  
  Date, IST time, duration, chunk count, `<HashChain>`, and the anchor line: `Anchored at 4:32 PM IST` using `formatIst12` (from the last chunk's `server_timestamp_ist`) or `Not yet anchored` if any chunk is pending.
- [ ] **S2-11 · `components/library/ExportChecklist.tsx`**  
  The 3-step Safe Pen-Drive Export Guide verbatim from `docs/specs.md` §3 (Copy, don't send / Never use WhatsApp, Telegram, or social media / Don't edit…). Show the separate playback note to play the video in Chrome or VLC. Exactly three checkboxes; all must be ticked to enable the Export button. State resets per case.
- [ ] **S2-12 · `components/library/StateSelect.tsx`**  
  `<select>` of Delhi / Maharashtra / Karnataka / Madhya Pradesh, default Delhi, sourced from `STATE_CONFIG`. Plus an editable Make/Model text input initialized from `CaseRow.device.make_model`.
- [ ] **S2-13 · `app/library/page.tsx`: replace the placeholder**  
  Case list (newest first) → per case: `CaseCard`, `ExportChecklist`, `StateSelect`, and the Export Evidence Pack button wired to `exportEvidencePack`. Remove the temporary two-link downloads. Show export errors inline (e.g. `STORAGE_CORRUPTION`). On load call `retryPending()`.
  Show `Export soon; browser storage can be cleared.` and warn on Export if any chunk is `PENDING`.
- [ ] **S2-14 · Interrupted-recording recovery**  
  In `lib/storage.ts` plus a call in `app/library/page.tsx`: any `status === 'RECORDING'` case on load is finalized from stored chunks (recompute the final file hash only). Needed so a tab crash mid-demo doesn't lose a case.

### Hour 14–16: Round-trip hardening

- [ ] **S2-15 · Cross-check test**  
  `lib/__tests__/roundtrip.test.ts`: build a synthetic case without Dexie/fake-indexeddb, run pure `buildManifest`, then feed the manifest and blob into pure `verifyEvidence` → `AUTHENTIC`, with `found_file_hash === manifest.final_file_hash`.
- [ ] **S2-16 · Verify page accepts the real ZIP**  
  Confirm the S1-17 ZIP path against a ZIP produced by S2-07 (not a hand-made one).

### ✅ SLICE 2 VERIFICATION GATE (Hour 16)

**Automated**

```bash
npm test          # crypto + verify matrix + pdf + roundtrip: all green
npx tsc --noEmit
```

**Manual, real phone → laptop**

1. Record about 8 s on the phone, Stop → lands on `/library`. The case shows `🔒 → 🔒`, and tapping a block shows its index and hash.
2. The anchor line reads `Anchored at <time> IST`. In airplane mode, a fresh case shows `Not yet anchored`.
3. Export is disabled until all 3 checklist items are ticked, then enabled.
4. Switch the state Delhi → Maharashtra → Karnataka → MP → Delhi. Re-export each. Page 1 header and cyber-cell line change; Pages 2–3 don't.
5. Unzip: video, `manifest.json`, PDF (3 pages, footer on all). Page 2 hash === `sha256sum evidence_*.webm`.
6. Drop the ZIP on `/verify` → green. Drop video + manifest → green. The hash shown by Verify equals PDF Page 2.
7. Search the PDF text for `admissible`: only the footer sentence matches (`Admissibility is decided solely by the court.`).
8. DevTools Network during export: zero requests.

## SLICE 3: Stage-Ready Polish & Tamper Stress-Testing (Hours 16–24)

**Outcome:** A calm, high-trust, mobile-first UI; robust offline behavior; the 3-method tamper test passed and documented; a backup demo pack that works with no Wi-Fi and no camera.

### Hour 16–19: Visual polish (Role D, plus anyone free)

**Design brief:** calm, high-contrast, large touch targets, readable under stress. No purple gradients, no generic dashboard cards, no marketing copy. Plain-language labels. Neutral palette (off-white, deep slate, one restrained green for sealed/authentic and one brick red for altered).

- [ ] **S3-01 · `app/layout.tsx`, `app/globals.css`**  
  Mobile-first shell, system font stack, a shared max-width column, a 48 px minimum tap target, and a minimal top bar with the product name plus text links to Record / Library / Verify. (This is nav, not an extra screen.)
- [ ] **S3-02 · Screen 1 polish: `app/page.tsx`, `components/record/*`**  
  Full-bleed camera preview; a large circular Start/Stop button; the `Pieces sealed: N ✔` counter in large type; IST clock and GPS dot as small muted text; the per-chunk anchor status as a single quiet line. A red recording indicator and an elapsed timer.
- [ ] **S3-03 · Offline / anchor-retry banner: `components/record/AnchorStatus.tsx`**  
  A slim banner when any chunk is `PENDING`: `Saved locally — will anchor when online`. It switches to `Anchored ✔` on success, with no layout jump. Retries run on the `online` event and on app load. No pop-ups, no modals.
- [ ] **S3-04 · Screen 2 polish: `components/library/*`**  
  The visual chain is clearly the hero element. The checklist is a numbered, bordered block with plain-language warnings (WhatsApp re-encodes → hash breaks). The Export button is visibly disabled and enabled. A confirmation line after export (`Evidence Pack downloaded`), with no admissibility language.
- [ ] **S3-05 · Screen 3 polish: `components/verify/VerdictCard.tsx`, `MismatchDetail.tsx`, `DropZone.tsx`**  
  A large green/red verdict card with the fixed strings from docs/ARCHITECTURE.md §4.  
  The one-line note under every result: "Authentic means this file is byte-identical to what was sealed. It does not mean the content is true or admissible."  
  Mismatch detail: `Chunk {i+1} (mm:ss–mm:ss elapsed) does not match` with the wall-clock IST range in small text; expected vs found hashes truncated and tap-to-expand; `Whole-file mismatch`; `Chunk count mismatch: expected N, found M`; `Anchor record lists chunks not in this pack`; `Anchor record disagrees with this pack at chunk {i+1}`. Show `No independent time record matched this pack.` whenever anchor status is not `MATCH`, and `k of N chunks anchored` for `PARTIAL`.  
  When the time source is the device clock, label it `device clock, not independently anchored`. Show the `found_file_hash` for cross-checking against the PDF.  
  Input errors appear inline in the drop zone, styled differently from verdicts.
- [ ] **S3-06 · PWA metadata: `public/manifest.webmanifest`, `app/layout.tsx`**  
  Name, icons, `display: standalone`, theme color. No service-worker work (out of scope).

### Hour 19–21: Tamper stress-test (everyone, this is the demo's credibility)

Use one fresh recording, exported as an Evidence Pack. Keep the pristine copy untouched. Run each method on a copy.

#### 3-Method Tamper Test Checklist

- [ ] **T1 · Trim 1 second** (video editor or `ffmpeg -ss 1 -i evidence.webm -c copy trimmed.webm`)  
  Drop `trimmed.webm` + original `manifest.json` on `/verify`.  
  Expected: `❌ Altered — Hash mismatch detected` + `Whole-file mismatch` (file size ≠ manifest, boundaries don't align). Fail if green.
- [ ] **T2 · Add a filter / re-export** (e.g. `ffmpeg -i evidence.webm -vf eq=brightness=0.1 filtered.webm`, or share the file via WhatsApp and pull it back)  
  Drop the result + `manifest.json`.  
  Expected: `❌ Altered` + `Whole-file mismatch`. Fail if green.
- [ ] **T3 · Edit a single byte in `manifest.json`**  
  Run this as three sub-cases, because the outcome depends on which field you touch:
  - T3a: change one hex character of `chunks[1].chunk_hash`. Expected: `❌ Altered`, failing chunk = 2 (1-based).
  - T3b: change one hex character of `chunks[0].chained_hash`. Expected: `❌ Altered`, failing chunk = 1.
  - T3c: change one hex character of `final_file_hash`. Expected: `❌ Altered` (whole-file hash mismatch).

Documented behavior, not a bug: editing a non-hash field (e.g. `app_version`, `device.make_model`) does not alter the verdict, because only hashes are bound. Do not demo this live; know the answer if a judge asks. A fully rewritten manifest (video edited and manifest regenerated consistently) is only caught by the anchor comparison (`ANCHOR_MISMATCH`), so the anchor must be reachable. Test that once explicitly.

**Extra checks (quick, same session)**

- [ ] **T4 · Rename the file only** → `✅ Authentic` (filename is not checked).
- [ ] **T5 · Unmodified file, Wi-Fi off on the laptop** → Before disconnecting, pre-open `/verify` and do not reload it; alternatively run `npm run build && npm start` locally. Expect `✅ Authentic` with device-clock label or anchor `UNREACHABLE` handled gracefully, in under 3 s.
- [ ] **T6 · Append one byte** → `❌ Altered` / `Whole-file mismatch`.
- [ ] **T7 · Truncate at an exact chunk offset** (`head -c <offset_bytes of chunk k>`) → `❌ Altered` / `Chunk count mismatch: expected N, found k`.

Record every result (pass/fail and the exact on-screen string) in a table at the bottom of this file. Any false green is a stop-the-line bug. Fix `lib/verify.ts` and re-run the whole matrix.

### Hour 21–22: Offline + resilience drills

- [ ] **S3-07 · Offline recording drill (docs/ARCHITECTURE.md §11-E)**  
  Airplane mode before Start, record 15 s, confirm the counter still increments and the banner shows. Reconnect → all chunks reach `ANCHORED` with no errors (`DUPLICATE` on retry is fine).
- [ ] **S3-08 · Stop-tail demo measurement (docs/ARCHITECTURE.md §2.4)**  
  Record on the demo phone 10 times, stopping at about 8 s. Measure the 2-chunk hit rate and verify that a stop at about 11 s yields 3 chunks. The demo script says "about 8 seconds → 2"; at stop time `t`, count is `⌈t/5⌉`. Do not suppress the tail chunk.
- [ ] **S3-09 · Fragmented-MP4 check (docs/ARCHITECTURE.md §12.1)**  
  If the demo phone is iOS Safari, record, export and verify end to end. If the round-trip fails, use an Android/Chrome phone for the demo and drop iOS from the stage path.

### Hour 22–24: Backup demo pack + rehearsal

- [ ] **S3-10 · Backup demo pack: `demo-backup/`** (create the folder; commit small files only)  
  From a real, successful recording (anchored while online), assemble:
  - `EvidencePack_<case_id>.zip`, the pristine original.
  - `tampered_trim.webm`, `tampered_filter.webm`, `manifest_byteedit.json`.
  - `screen-recording-demo.mp4`: a screen recording of the full 90-second run, as the last resort.
  - `README.txt`: the 5-line script for running Verify with these files.  
  Done when: `/verify` is pre-opened before laptop Wi-Fi is disabled (never reload), or runs locally with `npm run build && npm start`; the pristine pack shows green and all three tampered files show red.
- [ ] **S3-11 · Venue-failure plan** (as `demo-backup/FALLBACKS.md`, one screen long)
  - Camera or permission failure: skip live recording and show the backup pack on `/verify`, then export from a pre-recorded case already in IndexedDB on the demo phone (keep one).
  - Venue Wi-Fi failure: use phone hotspot; if that fails, pre-open `/verify` before disconnecting and do not reload, or run `npm run build && npm start` locally. The offline pack can verify green with `UNREACHABLE`.
  - Total failure: play `screen-recording-demo.mp4`.
  - Pre-grant camera, mic and GPS permissions on the demo phone and keep it on the deployed HTTPS URL.
- [ ] **S3-12 · Final audits (docs/specs.md §7 global fail conditions)**

```bash
grep -Rni "court-proof\|legally valid\|guaranteed admissible\|certified by law" app components lib   # → no hits (tests may reference them in the banned-list only)
grep -Rn "fetch(" lib components app    # → only lib/anchor-client.ts
```

  - Privacy audit: inspect requests with a body or cross-origin. Confirm only anchor POST/GET application payloads are sent, under 1 KB and with only the allowed fields. Grep for `sendBeacon|XMLHttpRequest|WebSocket|EventSource`.
  - Confirm all state helpline values and exact Schedule text were supplied by a human before Prompt 5; every value has official source URL comments, or unverified state lines are omitted.
  - Confirm no screen exists beyond `/`, `/library`, `/verify`.
- [ ] **S3-13 · Two full timed rehearsals** of the 90-second demo (docs/specs.md §7 a–d), on the real phone and laptop. Anyone on the team should be able to run it.

### ✅ SLICE 3 VERIFICATION GATE (Hour 24: the demo checklist)

Run the docs/specs.md §7 acceptance list as PASS/FAIL. All must pass.

**(a) Live recording (0:00–0:25)**

- [ ] One tap starts recording, no extra dialogs (permissions pre-granted).
- [ ] Stop at about 8 s yields `Pieces sealed: 2 ✔`; chunk count follows `⌈t/5⌉`.
- [ ] IST time is visible; GPS captured silently.
- [ ] `Anchored ✔` within 3 s of each seal.
- [ ] Stop → `/library` showing `🔒 → 🔒` and `Anchored at <time> IST`.

**(b) Green verify (0:25–0:45)**

- [ ] Pack (or video + manifest) dropped → `✅ Authentic — Unchanged since [IST]` in under 3 s.
- [ ] Network tab: no video bytes.

**(c) Red mismatch (0:45–1:10)**

- [ ] T1, T2, T3a, T3b and T3c all red with the correct detail string. Zero false greens.

**(d) Export (1:10–1:30)**

- [ ] All 3 checklist steps ticked, Export enabled.
- [ ] State switch visibly changes the Page 1 header and helpline.
- [ ] ZIP has the video, `manifest.json` and the PDF; the PDF is 3 pages for typical demo recordings (<=10 chunks), with full hashes and clean spillover beyond that.
- [ ] PDF Page 2 hash equals the Verify page's `found_file_hash` for the same file.
- [ ] No copy anywhere claims admissibility; the footer is present on every page.

**Global fail conditions (any one = demo fails):** video bytes leave the device; Recorder and Verifier disagree on an unmodified file; an extra screen appears; any admissibility guarantee appears in UI or PDF.

## Cut List (ruthless; drop in this order if time runs short)

1. S3-06 PWA metadata
2. S2-14 interrupted-recording recovery (keep only if time allows)
3. S3-09 iOS/MP4 path (default to Android Chrome)
4. Extra-checks T4–T7 (keep T1–T3 and the anchor-rewrite test)
5. Any visual polish beyond S3-02 and S3-05

**Never cut:** crypto golden tests, the tamper matrix, the privacy audit, the PDF footer and banned-phrase test, the backup demo pack.

## Open Items (carry from the specs; owners must close before Hour 24)

| # | Item | Owner | Status |
| --- | --- | --- | --- |
| 1 | State cyber-cell values verified against official sources (docs/specs.md §8, docs/ARCHITECTURE.md §12.7) | C | ☐ |
| 2 | Fragmented-MP4 concatenation verified on the demo device, or demo on Android/Chrome (docs/ARCHITECTURE.md §12.1) | B | ☐ |
| 3 | Stop-tail chunk hit rate measured; demo script wording agreed (docs/ARCHITECTURE.md §12.2) | D | ☐ |
| 4 | Anchor Supabase project reachable from the venue and from the phone's mobile data | C | ☐ |
| 5 | Manifest is unsigned: the answer to "what if the manifest is rewritten?" is the anchor comparison (docs/ARCHITECTURE.md §12.5). Rehearse the answer | A | ☐ |

## Tamper Test Results Log (fill in during Hour 19–21)

| Test | Expected | Actual on-screen string | Pass/Fail | Date/Time |
| --- | --- | --- | --- | --- |
| T1 Trim 1 s | Altered / Whole-file mismatch | | | |
| T2 Filter / re-export | Altered / Whole-file mismatch | | | |
| T3a chunk_hash byte edit | Altered / chunk 2 | | | |
| T3b chained_hash byte edit | Altered / chunk 1 | | | |
| T3c final_file_hash edit | Altered / whole-file | | | |
| Fresh self-consistent case, no anchor record | Authentic / NOT_FOUND / no-independent-time sub-line | | | |
| Anchor extra index / pending-index squat | Altered / anchor count or mismatch message | | | |
| Manifest + video rewritten consistently | Altered / anchor mismatch | | | |
| T4 Rename only | Authentic | | | |
| T5 Anchor offline | Authentic (anchor unreachable) | | | |
| T6 Append byte | Altered / Whole-file mismatch | | | |
| T7 Truncate at chunk offset | Altered / Chunk count mismatch | | | |
