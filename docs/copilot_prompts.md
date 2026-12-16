# docs/copilot_prompts.md — Evidence_maker (Tamper-Evident Witness)

Sequential playbook for GitHub Copilot Agent Mode. Run the prompts in order, one per chat. Do not start the next prompt until the verification step of the current one passes. All documentation paths below are repository-root-relative.

## Before you start

- Read the actual files at `docs/specs.md`, `docs/ARCHITECTURE.md`, `docs/tasks.md`, and `.github/copilot-instructions.md`. Do not copy or relocate the specs.
- Start every prompt in a fresh Agent Mode chat so context stays small.
- If Copilot proposes anything outside the three screens (`/`, `/library`, `/verify`), reject it.
- Task IDs (`S1-01` and so on) refer to `docs/tasks.md`.

## Prompt map

| # | Slice | Prompt | Task IDs | Hours |
| --- | --- | --- | --- | --- |
| 1 | 1 | Scaffold, types, crypto lock | S1-01, S1-02, S1-04, S1-05 | 0–2 |
| 2 | 1 | Time helpers and anchor service | S1-06 to S1-08 | 2–3 |
| 3 | 1 | Capture: storage, anchor client, recorder, Screen 1 | S1-09 to S1-12 | 3–6 |
| 4 | 1 | Manifest builder, Verifier, tamper matrix, /verify | S1-13 to S1-17 | 5–8 |
| 5 | 2 | State config and 3-page BSA PDF | S2-01 to S2-06 | 8–12 |
| 6a | 2 | Export pipeline and library UI | S2-07, S2-09 to S2-13 | 10–14 |
| 6b | 2 | Interrupted-recording recovery and roundtrip tests | S2-14 to S2-16 | 14–16 |
| 7 | 3 | Mobile-first polish of all three screens | S3-01 to S3-06 | 16–19 |
| 8 | 3 | Tamper stress-test, privacy audit, backup pack | S3-07 to S3-13 | 19–24 |

## SLICE 1: Core Crypto Loop (Hours 0–8)

### Prompt 1: Scaffold, Types, Crypto Lock

```text
READ FIRST: `.github/copilot-instructions.md`.
GOAL: Scaffold the Next.js project, copy the shared TypeScript types verbatim from the spec, and implement lib/crypto.ts with passing golden-vector tests before any UI exists.

FILES TO READ FIRST:
- .github/copilot-instructions.md
- docs/specs.md (sections 2, 3)
- docs/ARCHITECTURE.md (section 0 Determinism Rules, section 3 entirely including 3.4 and 3.5, sections 5 and 7)
- docs/tasks.md (S1-01, S1-02, S1-04, S1-05)

FILES TO CREATE / EDIT:
- package.json, tsconfig.json (strict: true), tailwind.config.ts, vitest.config.ts
- app/layout.tsx and app/page.tsx (a plain placeholder only)
- lib/types.ts
- lib/crypto.ts
- lib/__tests__/crypto.test.ts

STEPS:
1. Scaffold with: npx create-next-app@latest tamper-evident-witness --ts --tailwind --app --no-src-dir
2. Install dependencies: dexie jszip jspdf jspdf-autotable @supabase/supabase-js. Install dev dependencies: vitest @vitest/coverage-v8 @types/node. Add the script "test": "vitest run".
3. lib/types.ts: copy these verbatim from docs/ARCHITECTURE.md: Hex64, GpsFix, ManifestChunk, CaseManifest, AnchorRequest, AnchorResponse, AnchorError, AnchorRecord, AnchorLookupResponse, Verdict, FailureKind, ChunkMismatch, VerificationResult (section 5), plus CaseRow and ChunkRow (section 7).
4. lib/crypto.ts: implement section 3.4's exact formulas and exports (`sha256Hex`, `concatBytes`, `chainHash`, `isHex64`) while applying the specified TS 5.7-safe typed-array copy and previous-hash throw guard. Hash spec ID is TEW-HASH-v1; do not alter any formula or golden vector.
5. lib/crypto.ts: for typed-array input use the TS 5.7+-safe `new Uint8Array(view).buffer`. In `chainHash`, throw if `n > 0 && !isHex64(prev)`; never hash `"null"` or accept uppercase previous hashes.
6. lib/__tests__/crypto.test.ts: assert all 5 golden vectors unchanged. Also test that a subarray view hashes like a copy, empty input, `chainHash` throws for null and uppercase previous hashes, and the Blob path equals the Uint8Array path. Add one test proving chainHash(1, ...) uses the 64-character hex STRING of H_0 as UTF-8, not the 32 raw digest bytes.

HARD CONSTRAINTS:
- Do NOT modify, reorder, simplify, or "improve" the formulas, concatenation order, or UTF-8 encoding in section 3.
- Do NOT use any JS hashing library. Only crypto.subtle.digest('SHA-256', ...), and only inside lib/crypto.ts.
- Do NOT rename or add fields to any interface from sections 5 and 7.
- No `any`, no @ts-ignore, no TODO stubs.
- Do NOT build any UI beyond the default placeholder page.

VERIFICATION (run all and report output before ending the turn):
1. npx tsc --noEmit  -> must be clean
2. npm test -- crypto  -> all golden-vector tests green. If any vector differs, STOP and fix lib/crypto.ts; do not proceed.
3. grep -Rn "subtle.digest" lib app components  -> only lib/crypto.ts appears
4. npm run dev serves / without errors
```

### Prompt 2: Time Helpers and Anchor Service

```text
READ FIRST: `.github/copilot-instructions.md`.
GOAL: Build the IST time helpers and the hashes-only /api/anchor route with idempotent first-write-wins storage.

FILES TO READ FIRST:
- docs/ARCHITECTURE.md (section 1.2 privacy table, section 2.2 clock rules, section 5.2 anchor payloads, section 6 entirely)
- docs/specs.md (section 2 Privacy Boundary)
- docs/tasks.md (S1-06, S1-07, S1-08)
- lib/types.ts and lib/crypto.ts (read-only; import isHex64 from crypto.ts, do not re-implement it)

FILES TO CREATE / EDIT:
- lib/time.ts
- app/api/anchor/route.ts
- lib/anchor-store.ts
- supabase/schema.sql
- .env.example (SUPABASE_URL, SUPABASE_SERVICE_KEY, no real values)

STEPS:
1. lib/time.ts: formatIst(iso) -> "HH:MM:SS" using `hourCycle: 'h23'`, formatIstDate(iso) -> "DD/MM/YYYY", formatIst12(iso) -> e.g. "4:32 PM", formatElapsed(ms) -> "mm:ss", and `toIstIso(ms) = new Date(ms + 19800000).toISOString().replace('Z', '+05:30')`. Never use the device timezone.
2. supabase/schema.sql: the anchors table exactly as in section 6.2.
3. lib/anchor-store.ts: Supabase implementation, imported only by the route. If SUPABASE_URL is unset, use an in-process `Map` only (local dev only); no SQLite or JSON-file fallback.
4. app/api/anchor/route.ts:
   - POST: `await req.text()`, then `Buffer.byteLength(text, 'utf8') <= 1024` (else 413) before JSON parsing; content-type prefix check with `startsWith('application/json')`; parsed value must be a non-null plain object, not array. Allow exactly the 5 AnchorRequest keys (any other key -> 400 UNKNOWN_FIELD); validate lowercase UUID, numeric integer `chunk_index` 0-100000, both hashes via `isHex64`, and a syntactically and calendrically valid ISO timestamp (regex, finite `Date.parse`, reject impossible dates).
   - The server generates server_timestamp_ist via `toIstIso(Date.now())`. Never accept it from the client.
   - Primary key (case_id, chunk_index). Same payload again -> 200 status DUPLICATE with the ORIGINAL timestamp. Different hashes for an existing key -> 409 CONFLICT. First write wins; never update or delete.
   - Best-effort in-memory rate limit of 60 requests/min per IP (not a security control); client retries HTTP 429.
   - Log only case_id and chunk_index, never the body.
   - GET ?case_id= -> validate lowercase UUID and return AnchorLookupResponse sorted by chunk_index ascending, [] if unknown. Client constructs the query with `encodeURIComponent(case_id)`.
   - Return AnchorResponse / AnchorError shapes exactly as in section 5.2.

HARD CONSTRAINTS:
- No endpoint may accept or store video, GPS, user-agent, or device data.
- Do NOT add any other API route, auth, or admin/delete endpoint.
- Do NOT add fetch() calls anywhere in this prompt.
- No `any`. Use unknown plus narrowing for request parsing.

VERIFICATION (run and report output):
1. npx tsc --noEmit -> clean
2. Start npm run dev, then run:
   curl -s -X POST localhost:3000/api/anchor -H 'content-type: application/json' -d '{"case_id":"3f2b8c1e-9a4d-4e7b-8c55-1a2b3c4d5e6f","chunk_index":0,"chunk_hash":"'$(printf 'a%.0s' {1..64})'","chained_hash":"'$(printf 'b%.0s' {1..64})'","timestamp":"2026-12-14T10:30:05.000Z"}'
   -> ANCHORED with server_timestamp_ist ending +05:30
   Repeat the same call -> DUPLICATE with the same timestamp
   Add "gps":1 to the body -> 400 UNKNOWN_FIELD
   Change chunk_hash -> 409 CONFLICT
3. curl -s 'localhost:3000/api/anchor?case_id=3f2b8c1e-9a4d-4e7b-8c55-1a2b3c4d5e6f' -> records array with 1 entry
```

### Prompt 3: Capture (Storage, Anchor Client, Recorder, Screen 1)

```text
READ FIRST: `.github/copilot-instructions.md`.
GOAL: Implement local storage, the anchor client with retry, the serial-sealing Recorder, and a barebones Screen 1 that seals and anchors a chunk every 5 seconds.

FILES TO READ FIRST:
- docs/specs.md (section 3 Screen 1)
- docs/ARCHITECTURE.md (section 0, section 2 entirely, section 3.2, section 6.3, section 7)
- docs/tasks.md (S1-09 to S1-12)
- lib/crypto.ts, lib/types.ts, lib/time.ts (read-only; import from them)

FILES TO CREATE / EDIT:
- lib/storage.ts
- lib/device.ts
- lib/anchor-client.ts
- lib/recorder.ts
- app/page.tsx
- components/record/RecordButton.tsx, SealCounter.tsx, AnchorStatus.tsx, IstClock.tsx

STEPS:
1. lib/storage.ts: Dexie DB "tew" with exactly the section 7 schema (cases: 'case_id, created_at, status'; chunks: '[case_id+chunk_index], case_id, anchor_status'). Helpers: createCase, putChunk, getChunksOrdered(case_id) (always ordered by chunk_index), finalizeCase, updateChunkAnchor, listCases() (newest first), getPendingChunks().
2. lib/device.ts: `captureDevice()` uses `navigator.userAgentData?.getHighEntropyValues(['model'])` when available; on unsupported API, rejection, or empty model, return `''`. Do not infer a model from reduced User-Agent strings.
3. lib/anchor-client.ts: THE ONLY FILE ALLOWED TO CALL fetch(). anchorChunk(row) POSTs the 5 fields only, built with an explicit field picker (never spread the row). States: PENDING -> ANCHORING -> ANCHORED, and persist server_timestamp_ist. DUPLICATE counts as success; CONFLICT surfaces as an error. `lookupAnchors(case_id, timeoutMs = 2000)`. Treat 429 as retryable. Register `online` event listeners only inside `startRetryLoop()`, never at module import. retryPending() uses backoff 1s, 2s, 4s capped at 30s and runs on online/app load.
4. lib/recorder.ts: export MIME_FALLBACK_ORDER and TIMESLICE_MS = 5000 exactly as section 2.1. If no MIME is supported, show "This browser cannot record. Use Chrome or Safari 14.1+." and abort; mic denial gets a clear inline permission message. Recorder class:
   - On first Start best-effort `await navigator.storage?.persist?.()` inside `try/catch`. Start getUserMedia({ video: { facingMode: 'environment' }, audio: true }); GPS in parallel via getCurrentPosition with a 5 s timeout (failure -> gps = null, recording continues); case_id = crypto.randomUUID(); store `captureDevice()` on the CaseRow; set `t0 = performance.now()` and `start_timestamp = new Date().toISOString()` immediately before recorder.start(5000).
   - ondataavailable: ignore size === 0; push into the serial sealing queue (a promise chain, never concurrent).
   - seal() order is exactly: hash (sha256Hex and chainHash from lib/crypto.ts) -> write chunk to IndexedDB -> bump the UI counter -> enqueue the anchor (non-blocking).
   - Derive `elapsed_ms_end = round(e.timeStamp - t0)` per data event; the next `elapsed_ms_start` is the prior end (0 for the first chunk).
   - Stop: call `recorder.stop()`, await the `stop` event (final dataavailable has queued the tail), then drain the serial queue, assemble new Blob(chunksInOrder, { type: mime }), compute final_file_hash with sha256Hex, and finalize the CaseRow. Route `onerror` and unplanned `stop` through the same finalize path and stop all media tracks. Request screen wake lock in try/catch.
5. Screen 1 (barebones, unstyled): <video muted playsInline> preview, one large Start/Stop button, "Pieces sealed: N ✔", per-chunk anchor text ("Anchoring…" / "Anchored ✔" / "Saved locally — will anchor when online"), and an IST clock line. On Stop: router.push('/library'). No browser APIs at module scope; use `'use client'` and access APIs only in handlers or `useEffect`.

HARD CONSTRAINTS:
- Do NOT write any hashing code outside lib/crypto.ts. Do NOT call crypto.subtle anywhere else.
- Do NOT call fetch() outside lib/anchor-client.ts.
- The anchor payload is exactly { case_id, chunk_index, chunk_hash, chained_hash, timestamp }. No GPS, no UA, no video.
- Never process chunks concurrently. Never suppress the non-empty tail chunk.
- Do NOT add settings, onboarding, or extra routes. No styling beyond what is needed to tap a button on a phone.
- No `any`, no TODO stubs.

VERIFICATION (run and report):
1. npx tsc --noEmit -> clean
2. npm test -> still green (crypto vectors)
3. grep -Rn "fetch(" lib components app -> only lib/anchor-client.ts
4. grep -Rn "subtle.digest" lib app components -> only lib/crypto.ts
5. Manual in desktop Chrome: stop at about 8 s and verify 2 chunks (at stop time `t`, chunk count is `⌈t/5⌉`); statuses move Anchoring… -> Anchored ✔; rows appear in the anchors store. Audit requests with a body or cross-origin; no video bytes may be sent.
6. Manual offline test: set DevTools to Offline, record 10 s. The counter still increments and "Saved locally — will anchor when online" shows. Go back online and all chunks reach Anchored ✔.
```

### Prompt 4: Manifest Builder, Verifier, Tamper Matrix, /verify (Slice 1 Gate)

```text
READ FIRST: `.github/copilot-instructions.md`.
GOAL: Implement the manifest builder, the Verifier algorithm, the full tamper-matrix tests, and a barebones /verify page so the loop is demoable: record, verify green, edit a file, verify red.

FILES TO READ FIRST:
- docs/specs.md (section 3 Screen 3, section 5)
- docs/ARCHITECTURE.md (section 0, section 3.3, section 4 entirely, section 5.1 manifest validation, section 5.3, section 8 export procedure steps 1-4, section 11-C)
- docs/tasks.md (S1-13 to S1-17 and the Slice 1 Verification Gate)
- lib/crypto.ts, lib/types.ts, lib/storage.ts, lib/anchor-client.ts (read-only; import from them)

FILES TO CREATE / EDIT:
- lib/export.ts (partial: buildManifest and assembleVideo only; ZIP and PDF come later)
- lib/verify.ts
- lib/__tests__/verify.test.ts
- app/library/page.tsx (THROWAWAY placeholder: list cases, plain links to download the video and manifest.json)
- app/verify/page.tsx
- components/verify/DropZone.tsx

STEPS:
1. lib/export.ts: assembleVideo(case_id); pure `buildManifest(caseRow, chunks, makeModel)` per docs/ARCHITECTURE.md section 8 steps 1-4: assert contiguous indexes, assemble the Blob, recompute final_file_hash and abort with STORAGE_CORRUPTION if it differs from the stored value, compute offsets, set `device.make_model = makeModel || caseRow.device.make_model`, then run section 5.1 validation. No `state?` parameter. It never imports or calls Dexie (`lib/storage.ts`).
2. lib/verify.ts: implement docs/ARCHITECTURE.md section 4 EXACTLY with this signature: `verifyEvidence(video: ArrayBuffer, manifest: unknown, deps?: { lookupAnchors?: (id: string, ms: number) => Promise<AnchorLookupResponse | null> }): Promise<{ ok: false; input_error: string } | { ok: true; result: VerificationResult }>`. It is pure and never imports or calls Dexie (`lib/storage.ts`); Vitest Node tests need no `fake-indexeddb`.
   - Manifest validation errors are INPUT ERRORS, not verdicts.
   - Always run the whole-file hash AND the chunk pass.
   - L === S: chunk pass, slicing by manifest offsets, and recompute the chain from the FOUND bytes, never from manifest values.
   - L < S: boundary-truncation pass (CHUNK_COUNT_MISMATCH if L equals a chunk offset, else WHOLE_FILE_MISMATCH).
   - L > S: WHOLE_FILE_MISMATCH.
   - Start `lookupAnchors(case_id, 2000)` in parallel at step 1 with a 2 s timeout. GET query uses `encodeURIComponent(case_id)`. Handle MISMATCH, extra indexes, PARTIAL, UNREACHABLE, NOT_FOUND as in docs/ARCHITECTURE.md §4.
   - Precedence: CHUNK_COUNT_MISMATCH > CHUNK_HASH_MISMATCH > WHOLE_FILE_MISMATCH > ANCHOR_MISMATCH.
   - unchanged_since_ist = the last anchor's server_timestamp_ist, else manifest.end_timestamp labelled DEVICE_CLOCK.
   - Return a full VerificationResult including found_file_hash and duration_ms.
3. lib/__tests__/verify.test.ts: synthetic in-memory cases (real chainHash; no Dexie/fake-indexeddb). Cover all docs/ARCHITECTURE.md §11-C rows plus: fresh-case forgery -> AUTHENTIC + NOT_FOUND + DEVICE_CLOCK + sub-line; anchor extra index and squatted pending index; ZIP with two videos -> input error; invalid/nonpositive/fractional size, invalid offset, uppercase hash, invalid UUID/timestamp; 0-byte file; N=1 truncation; duplicate-chunk file; flip in last chunk; boundary truncation plus earlier flip -> CHUNK_COUNT_MISMATCH precedence; bounded lookup timeout; PARTIAL text says `k of N chunks anchored`.
4. app/verify/page.tsx + DropZone: accept a ZIP only when exactly one video entry basename matches `manifest.video_filename` (ignore `__MACOSX/` and directories), or exactly one `.json` and one other file. Read files only with File.arrayBuffer(). Show input errors inline. Show fixed verdict strings, non-MATCH sub-line `No independent time record matched this pack.`, PARTIAL count, and fixed mismatch messages (`Anchor record lists chunks not in this pack`; `Anchor record disagrees with this pack at chunk {i+1}`). Show found_file_hash and the note under every result. Elapsed label is `(mm:ss–mm:ss elapsed)`, with wall-clock IST separately.

HARD CONSTRAINTS:
- Do NOT re-implement hashing: import sha256Hex and chainHash from lib/crypto.ts.
- The Verifier must NEVER pass video bytes to fetch or any network call. Its only network call is lookupAnchors.
- Only two verdicts exist. Never add a third verdict; malformed input is an inline input error.
- Do NOT change any interface in lib/types.ts.
- Do NOT style beyond functional. No extra screens.
- No `any`, no TODO stubs.

VERIFICATION (SLICE 1 GATE; run and report):
1. npx tsc --noEmit -> clean
2. npm test -> crypto vectors AND every tamper-matrix row green
3. grep -Rn "subtle.digest" lib app components -> only lib/crypto.ts
4. grep -Rn "fetch(" lib components app -> only lib/anchor-client.ts
5. Manual on the deployed HTTPS URL on the real phone: record about 8 s, Stop; expect 2 chunks. On /library download the video and manifest.json, and the video plays. On /verify drop the video + manifest -> green in under 3 s.
6. Flip a byte: printf '\x00' | dd of=<file> bs=1 seek=100000 conv=notrunc. Drop it -> "❌ Altered" with the failing chunk named.
7. Audit requests with a body or cross-origin during steps 5-6 and grep for sendBeacon, XMLHttpRequest, WebSocket, and EventSource. No video bytes.

If the gate is not met, fix it here. Do not start Slice 2.
```

## SLICE 2: BSA PDF & Export UX (Hours 8–16)

### Prompt 5: State Config and the 3-Page BSA PDF

```text
READ FIRST: `.github/copilot-instructions.md`.
GOAL: Build the 4-state config and a client-side 3-page BSA Section 63(4)(c) PDF generator with tests for the footer, banned phrases, and state-independence of Pages 2 and 3.

FILES TO READ FIRST:
- docs/specs.md (section 1 Legal Guardrail, section 4 PDF Specification entirely, section 8)
- docs/ARCHITECTURE.md (section 9 entirely, section 5.1 CaseManifest)
- docs/tasks.md (S2-01 to S2-06)
- lib/types.ts, lib/time.ts (read-only; use formatIst and formatIstDate for Date and Time)

FILES TO CREATE / EDIT:
- lib/state-config.ts
- lib/pdf.ts
- lib/__tests__/pdf.test.ts

STEPS:
1. Human pre-flight: use the exact four state cyber-cell values verified by the user from official sources, with each official source URL supplied as a comment. If any value is unverified, represent it as absent and omit that state's cyber-cell line; print national helplines only. Never invent or print a placeholder. The user must also supply the exact statutory Schedule wording as constants from the Gazette; NEVER author or paraphrase statutory wording.
2. lib/state-config.ts: export StateCode ('DL' | 'MH' | 'KA' | 'MP'), StateConfig, NATIONAL_HELPLINES (181, 112, 1930) and STATE_CONFIG with the EXACT court header strings from `docs/specs.md` §4. Default is DL. Include only human-verified cyber-cell values and source URL comments.
3. lib/pdf.ts: `buildEvidencePdf(manifest: CaseManifest, state: StateCode, makeModel: string): Promise<Uint8Array>`. Initialize `new jsPDF({ compress: false })` for reliable PDF text assertions from the returned Uint8Array. Use jsPDF + jspdf-autotable, A4 portrait, no network calls.
   - Page 1: label "Cover sheet (template, not a court form)", two-line state court header, blank Case/FIR No., Petitioner/Complainant, Respondent/Accused lines, the title "ELECTRONIC EVIDENCE — CERTIFICATE UNDER SECTION 63(4)(c), BSA 2023", national helplines, and a verified state cyber-cell line only if available. ONLY this page reads STATE_CONFIG.
   - Page 2 (Part A, identical across states): caption "To be filled by the Party". Auto-fill ONLY from the manifest: Device Type, Make/Model, SHA-256 value (= manifest.final_file_hash), algorithm SHA-256, Date DD/MM/YYYY IST and Time HH:MM:SS IST, GPS (gps_start or "Not captured"), and the fixed notice "Date, time, GPS and device are reported by the recording device and are not independently verified." Use exact human-supplied statutory Schedule wording constants. Blank hand-fill lines: Name, Father's/Spouse's Name, Address, IMEI/Serial No., Signature, Place, Date of signing.
   - Page 3 heading: "Hash Report (enclosure)". Table columns (#, Time range (elapsed), full 64-character Chunk SHA-256, full 64-character Chained SHA-256, Anchored (Y/N + IST time)). Three pages for typical demo recordings (<=10 chunks); spills cleanly beyond that. Under it, use the required anchor disclaimer verbatim. Bottom half is fully blank Part B captioned "Expert", including blank Hash value, Hash algorithm, Device particulars, expert name, designation, qualification, hash method, declaration and signature lines; no auto-fill.
   - Draw the footer on EVERY page in a final loop over all pages, verbatim: "Prepared to assist compliance with BSA 2023 s.63. Admissibility is decided solely by the court."
4. lib/__tests__/pdf.test.ts: assert exactly 3 pages for a 2-chunk manifest; test footer on every page, banned phrases, no "undefined"/"null"/"NaN"/the placeholder string (construct its text in the test as `"Verify " + "before use"`), every complete 64-character hash is present, Part B is constant across inputs, Page 2's non-verified notice is present, and Page 1 differs while Pages 2–3 are identical across states. Document and test the 10-, 11-, and 25-chunk page behavior. Include Latin-only make_model handling. Run text assertions against the returned Uint8Array.

HARD CONSTRAINTS:
- The certificate format is UNIFORM. State selection changes ONLY the Page 1 header and helpline lines.
- Never write "court-proof", "legally valid", "guaranteed admissible", "certified by law", or any admissibility guarantee. The words "BSA Section 63-ready" are fine.
- Part B stays fully blank and is never auto-filled.
- Do NOT add a network call. Do NOT add PDF fields that are not in docs/specs.md section 4.
- Do NOT add states beyond the 4. No `any`, no TODO stubs.

VERIFICATION (run and report):
1. npx tsc --noEmit -> clean
2. npm test -- pdf -> green
3. npm test -> everything still green
4. grep -Rni "court-proof\|legally valid\|guaranteed admissible\|certified by law" app components lib -> no hits outside the banned-list array in pdf.test.ts
5. Report whether any helpline value was omitted because human verification/source was not supplied; never invent a value.
```

### Prompt 6a: Export Pipeline and Library UI

```text
READ FIRST: `.github/copilot-instructions.md`.
GOAL: Finish the Evidence Pack ZIP export and build Screen 2 (case library, visual hash chain, pen-drive checklist, state selector, export button) so a PDF hash matches what the Verifier reports.

FILES TO READ FIRST:
- `docs/specs.md` (section 3 Screen 2 and the Safe Pen-Drive Export Guide, section 4)
- `docs/ARCHITECTURE.md` (section 8 entirely, section 9 table)
- `docs/tasks.md` (S2-07, S2-09 to S2-13)
- lib/export.ts (existing partial), lib/pdf.ts, lib/state-config.ts, lib/device.ts, lib/storage.ts (all read-only unless listed below)

FILES TO CREATE / EDIT:
- lib/export.ts (add exportEvidencePack)
- components/library/HashChain.tsx
- components/library/CaseCard.tsx
- components/library/ExportChecklist.tsx
- components/library/StateSelect.tsx
- app/library/page.tsx (replace the throwaway placeholder entirely)

STEPS:
1. lib/export.ts: `exportEvidencePack(case_id, state, makeModel)`: load the case and ordered chunks, call pure `buildManifest(caseRow, chunks, makeModel)`, refresh each chunk's anchor info from IndexedDB (ANCHORED + server_timestamp_ist, else PENDING), build the PDF from the SAME manifest object, then JSZip with compression 'STORE' containing evidence_<case_id>.<ext> (exact assembled blob bytes), manifest.json (JSON.stringify(m, null, 2)) and BSA_Section63_Evidence_Pack.pdf. Trigger the download as EvidencePack_<case_id>.zip. ZERO network calls. Warn if any chunk is PENDING.
2. HashChain.tsx: one 🔒 per chunk joined by →; tap shows "Chunk {i+1}" and the truncated hash (abcd1234…ef56); horizontally scrollable.
3. CaseCard.tsx: date, IST time, duration, chunk count, HashChain, and the anchor line "Anchored at 4:32 PM IST" using formatIst12 (from the last chunk's server_timestamp_ist) or "Not yet anchored" if any chunk is pending.
4. ExportChecklist.tsx: the 3 steps verbatim from `docs/specs.md` §3 Safe Pen-Drive Export Guide. Show the separate playback note to play the video in Chrome or VLC. Exactly three checkboxes; all must be ticked to enable Export; the state resets per case.
5. StateSelect.tsx: dropdown of Delhi / Maharashtra / Karnataka / Madhya Pradesh sourced from STATE_CONFIG, default Delhi, plus a Make/Model text input initialized from `CaseRow.device.make_model` and editable by the user.
6. app/library/page.tsx: cases newest first; per case: CaseCard, ExportChecklist, StateSelect and Export Evidence Pack button. Show export errors inline (e.g. STORAGE_CORRUPTION). Call retryPending() on load. Show the calm note "Export soon; browser storage can be cleared."

HARD CONSTRAINTS:
- Do NOT change hashing logic, the manifest schema, or the Verifier algorithm. Use buildManifest output as the single data source for both manifest.json and the PDF.
- The video in the ZIP must be the exact bytes of new Blob(chunks in index order). No transcoding, no compression (STORE).
- Export button disabled until all 3 checklist items are ticked.
- No new fetch() calls, no sharing links, no email/WhatsApp share button. No extra routes.
- No admissibility claims in any copy; after export show only "Evidence Pack downloaded".
- No `any`, no TODO stubs.

VERIFICATION:
1. npx tsc --noEmit -> clean
2. npm test -> crypto, verify matrix, pdf and roundtrip all green
3. Manual, real phone then laptop:
   a. Record about 8 s; Stop lands on /library showing 🔒 → 🔒; tapping a block shows its index and hash.
   b. The anchor line reads "Anchored at <time> IST"; an offline case reads "Not yet anchored".
   c. Export is disabled until all 3 boxes are ticked.
   d. Switch Delhi -> Maharashtra -> Karnataka -> Madhya Pradesh -> Delhi and re-export each: Page 1 header and cyber-cell line change, Pages 2-3 don't.
   e. Unzip: the video, manifest.json and a 3-page PDF with the footer on every page. sha256sum evidence_*.webm equals the PDF Page 2 hash.
   f. Drop the ZIP on /verify -> green; drop video + manifest -> green; the found_file_hash shown equals PDF Page 2.
   g. Search the PDF for "admissible": only the footer sentence matches.
   h. DevTools Network during export shows zero requests.
```

### Prompt 6b: Interrupted Recording Recovery and Roundtrip Tests

```text
READ FIRST: `.github/copilot-instructions.md`.
GOAL: Recover interrupted recordings from local storage and prove the pure manifest/verifier roundtrip under Vitest's Node environment.

FILES TO READ FIRST:
- `docs/specs.md` (section 3 Screen 2 and section 5)
- `docs/ARCHITECTURE.md` (sections 4, 5, 7, and 8)
- `docs/tasks.md` (S2-14 to S2-16 and Slice 2 Verification Gate)
- lib/storage.ts, lib/export.ts, lib/verify.ts, lib/crypto.ts, lib/types.ts (read-only except storage.ts)

FILES TO CREATE / EDIT:
- lib/storage.ts (interrupted-recording recovery only)
- app/library/page.tsx (recovery invocation only, if needed)
- lib/__tests__/roundtrip.test.ts

STEPS:
1. On library load, find any CaseRow with `status === 'RECORDING'`; finalize it using stored chunks in index order, assemble the Blob, recompute only the final file hash, and mark the case COMPLETE. Do not re-hash stored chunk values.
2. `lib/__tests__/roundtrip.test.ts`: construct synthetic CaseRow/chunks in memory without importing Dexie or `lib/storage.ts`; pure `buildManifest(caseRow, chunks, makeModel)` then pure `verifyEvidence(video, manifest, { lookupAnchors: async () => null })` must return `{ ok: true, result }`, `AUTHENTIC`, and `found_file_hash === manifest.final_file_hash`. No `fake-indexeddb`.
3. Keep the existing manifest schema, cryptographic formulas, and verifier behavior unchanged.

HARD CONSTRAINTS:
- `buildManifest` and `verifyEvidence` never import or call Dexie (`lib/storage.ts`).
- No new dependency and no new route or screen.
- No `any`, no TODO stubs.

VERIFICATION:
1. `npx tsc --noEmit` -> clean.
2. `npm test -- roundtrip` -> pass in Vitest Node environment without fake-indexeddb.
3. `npm test` -> all tests pass.
```

## SLICE 3: Polish & Tamper Stress-Test (Hours 16–24)

### Prompt 7: Mobile-First Polish of the Three Screens

```text
READ FIRST: `.github/copilot-instructions.md`.
GOAL: Apply a calm, high-trust, mobile-first visual design to the three existing screens without changing any logic, copy strings, or data contracts.

FILES TO READ FIRST:
- .github/copilot-instructions.md (section 6 UI Craft)
- docs/specs.md (section 3 for all three screens, section 1 guardrail wording)
- docs/ARCHITECTURE.md (section 4 UI wording rule)
- docs/tasks.md (S3-01 to S3-06 and the Design brief)
- All existing files in app/ and components/ (read-only until you edit them below)

FILES TO CREATE / EDIT:
- app/layout.tsx, app/globals.css
- app/page.tsx, components/record/*
- app/library/page.tsx, components/library/*
- app/verify/page.tsx, components/verify/DropZone.tsx
- components/verify/VerdictCard.tsx and components/verify/MismatchDetail.tsx (new)
- public/manifest.webmanifest

DESIGN BRIEF:
- Palette: off-white background, deep slate text, ONE restrained green (sealed/authentic), ONE brick red (altered). System font stack. Minimum 48 px tap targets. High contrast.
- Layout shell: shared max-width column and a minimal top bar with the product name and text links Record / Library / Verify. This is navigation, not a new screen.
- Screen 1: full-bleed camera preview, a large circular Start/Stop button, a red recording dot plus elapsed timer, "Pieces sealed: N ✔" in large type, the IST clock and a GPS dot as small muted text, and one quiet line for anchor status. A slim banner when any chunk is PENDING reading "Saved locally — will anchor when online", switching to "Anchored ✔" with no layout jump. No modals or pop-ups.
- Screen 2: the hash chain is the hero element. The checklist is a numbered, bordered block with plain warnings (WhatsApp re-encodes video, so the hash breaks). The Export button is clearly disabled vs enabled. After export, show "Evidence Pack downloaded" only.
- Screen 3: a large green/red VerdictCard using the exact fixed strings. The note sits under every result. MismatchDetail shows `Chunk {i+1} (mm:ss–mm:ss elapsed) does not match` with the wall-clock IST range in small text, expected vs found hashes truncated and tap-to-expand, `Whole-file mismatch`, `Chunk count mismatch: expected N, found M`, `Anchor record lists chunks not in this pack`, and `Anchor record disagrees with this pack at chunk {i+1}`. When anchor status is not MATCH, show `No independent time record matched this pack.`; for PARTIAL show `k of N chunks anchored`. When time_source is DEVICE_CLOCK, label it `device clock, not independently anchored`. Show found_file_hash. Input errors appear inline, distinct from verdicts.
- PWA: public/manifest.webmanifest with name, icons, display standalone, theme color, linked from layout.tsx. No service worker.

HARD CONSTRAINTS:
- Change presentation only. Do NOT alter lib/*, the hashing, the Verifier logic, the manifest schema, or any fixed UI string.
- Keep anchor offline/retry state in the existing anchor client, but keep all banner presentation logic in the component; do not modify `lib/anchor-client.ts` for UI.
- NO purple gradients, generic SaaS dashboard cards, marketing copy, extra emoji, raw JSON dumps, stack traces, or full 64-char hashes by default.
- Do NOT add routes, settings, onboarding, dashboards or modals. No new dependencies; Tailwind only.
- No admissibility claims anywhere.
- No `any`, no TODO stubs.

VERIFICATION (run and report):
1. npx tsc --noEmit -> clean
2. npm test -> all green (nothing in lib/ should have changed)
3. npm run build -> succeeds
4. Confirm this presentation-only prompt introduced no changes under `lib/` (`git diff --exit-code -- lib`).
5. grep -Rn "fetch(" lib components app -> only lib/anchor-client.ts
6. Manual at 375 px width in DevTools device mode: all three screens are usable with one thumb, nothing overflows horizontally except the scrollable hash chain, and the tap targets are at least 48 px.
```

### Prompt 8: Tamper Stress-Test, Privacy Audit, Backup Pack, Final Gates

```text
READ FIRST: `.github/copilot-instructions.md`.
GOAL: Prove there is no false green under any tested mutation, complete the final audits, and produce the offline backup demo pack and fallback plan.

FILES TO READ FIRST:
- `docs/specs.md` (section 7 acceptance criteria and global fail conditions)
- `docs/ARCHITECTURE.md` (section 11 entirely, section 12 open items)
- `docs/tasks.md` (Hour 19-24, the Tamper Test Results Log, Cut List, Open Items)
- lib/verify.ts and lib/__tests__/verify.test.ts (read-only unless you find a bug)

FILES TO CREATE / EDIT:
- scripts/make-tamper-fixtures.mjs (small Node script; builds tampered copies from an exported pack; no network)
- demo-backup/README.txt (5-line script to run Verify with these files)
- demo-backup/FALLBACKS.md (one screen long)
- docs/tasks.md (fill in the Tamper Test Results Log table only)
- lib/verify.ts ONLY if a test exposes a bug; any fix must keep docs/ARCHITECTURE.md section 4 intact and re-run the full matrix.

AGENT STEPS (automated/local work only):
1. In scripts/make-tamper-fixtures.mjs, from one pristine unzipped Evidence Pack, generate these fixtures:
   - T1: trim 1 s with ffmpeg (-ss 1 -c copy) -> expect Altered / Whole-file mismatch
   - T2: filter or re-encode (ffmpeg eq=brightness=0.1) -> expect Altered / Whole-file mismatch
   - T3a: edit one hex char of chunks[1].chunk_hash -> expect Altered, chunk 2
   - T3b: edit one hex char of chunks[0].chained_hash -> expect Altered, chunk 1
   - T3c: edit one hex char of final_file_hash -> expect Altered / whole-file
   - T4: rename only -> expect Authentic
   - T6: append one byte -> expect Altered / Whole-file mismatch
   - T7: head -c <offset_bytes of chunk k> -> expect Altered / Chunk count mismatch: expected N, found k
   - Also one "video edited AND manifest regenerated consistently" case -> expect Altered / anchor mismatch (needs the anchor reachable). T5 (unmodified, laptop offline) -> expect Authentic with the anchor UNREACHABLE.
2. Run automated tests and static privacy audits. Define the network audit as requests with a body or cross-origin; grep for `sendBeacon|XMLHttpRequest|WebSocket|EventSource`.
3. Generate the backup script and FALLBACKS.md with the safe offline options: pre-open `/verify` before disconnecting and never reload, or run `npm run build && npm start` locally. Keep logs/results blank until a human executes the demo.

HUMAN-ONLY STEPS (the agent must not claim these passed without a person actually running them):
1. On a real phone, perform the offline drill: airplane mode before Start, record 15 s, confirm the counter and banner, reconnect, then confirm anchors finish.
2. On the demo phone, stop at about 8 s for 2 chunks and separately about 11 s for 3 chunks; record ten repetitions of the 8 s hit rate. Never suppress the tail chunk.
3. Create and run the actual demo backup pack from a successful recording. Verify it by opening `/verify` while online, then disconnect laptop Wi-Fi without reloading; alternatively run `npm run build && npm start` locally. Do not mark a result PASS until run.
4. Run all phone/laptop acceptance checks in `docs/specs.md` §7 twice and fill the Tamper Test Results Log in `docs/tasks.md` with observed strings and PASS/FAIL.
5. Inspect DevTools Network during record/export/verify. Check requests with a body or cross-origin; confirm no video, GPS, device, or User-Agent application payload. Confirm the host-visible HTTP metadata distinction is documented.

HARD CONSTRAINTS:
- Do NOT weaken, skip, or delete any test to make it pass. Do NOT change the verdict strings or the verdict precedence.
- Do NOT edit lib/crypto.ts. Do NOT change the manifest schema.
- Do NOT add a third verdict. Do NOT add any screen.
- Do NOT write any copy claiming admissibility.
- Report honestly any row that fails or any value you could not verify (state helpline numbers). Do NOT mark a row PASS without actually running it.

VERIFICATION (SLICE 3 GATE; run and report):
1. Agent: `npx tsc --noEmit`, `npm test`, `npm run build` all pass.
2. Agent: `grep -Rn "fetch(" lib components app` -> only lib/anchor-client.ts; `grep -Rn "subtle.digest" lib app components` -> only lib/crypto.ts.
3. Agent: banned-phrase grep has no hits outside the test banned-list; confirm only `/`, `/library`, `/verify` routes; verify state values have official source URL comments or are omitted.
4. Agent: audit requests with a body or cross-origin and grep `sendBeacon|XMLHttpRequest|WebSocket|EventSource`; document that network boundary.
5. Human: perform physical device/browser/network acceptance checks from the HUMAN-ONLY steps and report actual PASS/FAIL. The agent must not fabricate these results.
```

## Cut List (if time runs short, drop in this order)

1. PWA metadata (in Prompt 7)
2. Interrupted-recording recovery (in Prompt 6, step 6)
3. iOS/MP4 path (demo on Android Chrome)
4. Fixtures T4–T7 (keep T1–T3 and the anchor-rewrite case)
5. Any polish beyond Screen 1 and the VerdictCard

**Never cut:** the crypto golden tests, the tamper matrix, the privacy audit, the PDF footer and banned-phrase test, and the backup demo pack.
