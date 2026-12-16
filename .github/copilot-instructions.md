# Copilot Instructions: Evidence_maker (Tamper-Evident Witness)

**Positioning:** "e-Sakshya for Citizens". A mobile-first PWA that seals video evidence with a SHA-256 hash chain and exports a BSA Section 63-ready Evidence Pack.

## 0. Read First

- Before editing anything, read `docs/specs.md` (what) and `docs/ARCHITECTURE.md` (how, byte-level). `docs/tasks.md` only sequences work.
- Conflict rule: `docs/specs.md` wins on scope and UX. `docs/ARCHITECTURE.md` wins on bytes and schemas. If a task conflicts with either, the spec wins.
- Found a gap? Flag it in one or two lines and propose the smallest fix. Never invent features, tables, endpoints, or screens.

## 1. Scope: Exactly 3 Screens

- `/` Record, `/library` Case Library & Export, `/verify` Public Verify. Nothing else.
- Allowed: minimal top nav (text links) in `layout.tsx` and the PWA manifest.
- Banned: login/auth, accounts, settings, onboarding, dashboards, sharing links, notifications, video editing, cloud sync, AI chatbot or footage analysis, native builds, IoT, extra states beyond DL/MH/KA/MP, per-state certificate formats.
- Verifier input problems (bad ZIP, invalid manifest) are inline input errors, never a third verdict. Verdicts are only `✅ Authentic` or `❌ Altered`.

## 2. Hard Privacy Boundary

- Raw video/audio bytes never leave the browser. No upload route, no video in any request body, no cloud video storage.
- The only application-data network requests are `POST`/`GET /api/anchor`; ordinary same-origin framework/static requests may also occur.
  - `POST` body is exactly `{ case_id, chunk_index, chunk_hash, chained_hash, timestamp }`. Build it with an explicit field picker. Never spread a row or manifest into the body.
  - `GET` is `?case_id=<uuid>` and returns hashes only.
- GPS, User-Agent, device make/model, and state selection are never sent as application data; standard HTTP metadata is visible to the host and is not stored in the anchor table. App values stay local (IndexedDB, manifest, PDF only).
- Every `fetch(` lives in `lib/anchor-client.ts`. `grep -Rn "fetch(" lib components app` must show nothing else.
- Audit requests with a body or cross-origin; also search for `sendBeacon`, `XMLHttpRequest`, `WebSocket`, and `EventSource`.
- The anchor route rejects extra keys with `400 UNKNOWN_FIELD`, enforces a 1 KB body limit and `application/json`, and never logs bodies beyond `case_id` and `chunk_index`.
- Anchor storage is first-write-wins: no updates, no deletes. The server generates `server_timestamp_ist`; never accept it from the client.

## 3. Cryptographic Determinism (TEW-HASH-v1)

- All hashing lives only in `lib/crypto.ts`. Recorder, Verifier, export, and tests import it. `grep -Rn "subtle.digest" lib app components` must return only `lib/crypto.ts`.
- Never change any of these:
  - `chunk_hash_n = hex(SHA-256(chunk_n_bytes))`
  - `H_0 = hex(SHA-256(chunk_0_bytes || UTF8(case_id + start_timestamp)))`
  - `H_n = hex(SHA-256(chunk_n_bytes || UTF8(H_{n-1})))`, where `H_{n-1}` is the 64-char ASCII hex string, not raw digest bytes.
  - `final_file_hash = hex(SHA-256(bytes of new Blob(chunks in index order)))`
  - `||` is raw byte concatenation with no separator and no length prefix.
- Hash raw `ArrayBuffer` bytes only. Never hash base64, data URLs, re-muxed output, decoded frames, or `manifest.json`.
- Hex is lowercase, 64 chars, no prefix (`^[0-9a-f]{64}$`).
- `case_id`, `start_timestamp`, and previous hashes are used verbatim as stored. Never trim, re-parse, or re-case them.
- The exported video is exactly `new Blob(chunksInOrder)`. Never transcode, trim, or re-mux it. The ZIP uses `compression: 'STORE'`.
- Do not change the `CaseManifest`, `AnchorRequest`, or `VerificationResult` schemas, or the Dexie schema, from `docs/ARCHITECTURE.md` §5 and §7. A hash-formula change requires a new spec ID plus a Verifier that rejects unknown IDs.
- The Verifier recomputes the chain from found bytes, never from manifest values. Verdict precedence is `CHUNK_COUNT_MISMATCH > CHUNK_HASH_MISMATCH > WHOLE_FILE_MISMATCH > ANCHOR_MISMATCH`.
- Seal chunks through the serial queue only (no concurrent sealing). Order inside `seal()`: hash, write chunk to IndexedDB, bump UI counter, enqueue anchor. Anchoring never blocks sealing.
- Ignore empty `dataavailable` blobs. Do not suppress the non-empty tail chunk.
- The golden vectors in `lib/__tests__/crypto.test.ts` (docs/ARCHITECTURE.md §3.5) must stay green. If one fails, stop and fix before any other work.
- Time: store UTC ISO-8601 (ms, Z). Display in IST only via `lib/time.ts` (`Asia/Kolkata`). Never use the device timezone.
- SSR: no browser API at module scope; use `'use client'` on interactive components; touch browser APIs only in handlers or `useEffect`.
- Recorder stop must await the `stop` event before draining the serial queue. Route `onerror` and unplanned `stop` through finalization, stop all tracks, and request screen wake lock best-effort.
- UI chunk numbers are 1-based. All data and indexes are 0-based.

## 4. Tech Stack

- Next.js (App Router), TypeScript, Tailwind CSS, Dexie (IndexedDB), JSZip, jsPDF + jspdf-autotable, Supabase (free tier) for the anchor table, Vitest.
- TypeScript strict mode. No `any`, no `@ts-ignore`, no non-null `!` to silence errors. Use `unknown` plus narrowing.
- Use Web Crypto (`crypto.subtle.digest`) only. No JS hashing libraries.
- No auth, no cloud video storage, no paid APIs, no analytics or third-party network calls.
- Don't rely on JSON files for storage on serverless. Use Supabase in production; an in-process `Map` is the only local-dev store.
- Don't add dependencies beyond the ones above without flagging the need first.

## 5. Legal Copy Guardrail

- Use "BSA Section 63-ready" and "assists compliance with BSA 2023 s.63". The app does not guarantee admissibility, is not legal advice, and does not replace a lawyer or forensic expert.
- Banned strings anywhere in UI, PDF, comments, or tests' expected output: `court-proof`, `legally valid`, `guaranteed admissible`, `certified by law`. (Tests may list them only as the banned set.)
- Every PDF page footer, verbatim: `Prepared to assist compliance with BSA 2023 s.63. Admissibility is decided solely by the court.`
- Verify UI note under every result, verbatim: "Authentic means this file is byte-identical to what was sealed. It does not mean the content is true or admissible."
- Anchor must be described as "an external timestamp record on a third-party service, not a notary or trusted timestamping authority".
- Never author or paraphrase statutory Schedule text; use exact human-supplied constants. Human-verify helplines and provide official source URL comments before PDF work. If unverified, omit that state's cyber-cell line and print national helplines only. Never print placeholder text.
- PDF is 3 pages for typical demo recordings (<=10 chunks) and spills cleanly beyond that. Print every PDF hash in full (64 lowercase hex characters).
  - Page 1: state cover sheet. This is the only page that reads `STATE_CONFIG`.
  - Page 2: Part A, uniform across states. It is auto-filled from the manifest only, with blank hand-fill lines for personal fields.
  - Page 3: hash log plus a fully blank Part B (no auto-fill).
- State selection changes only the Page 1 court header and helpline lines. Pages 2–3 must be identical across all four states.
- State cyber-cell numbers live only in `STATE_CONFIG`. Never invent or guess them. Use only values with an official source URL in a code comment. If unverified, omit that state's line and print national lines only.

## 6. UI Craft

- Calm, high-trust, mobile-first, readable under stress. Minimum 48 px tap targets, high contrast, plain-language labels.
- Palette: off-white, deep slate, one restrained green (sealed/authentic), one brick red (altered).
- Ban: purple gradients, generic SaaS dashboard cards, marketing copy, emoji clutter beyond the specced `🔒 → 🔒`, `✔`, `✅`, `❌`.
- Ban in end-user views: raw JSON dumps, stack traces, debug output, console noise, full 64-char hashes by default. Show truncated hashes (`abcd1234…ef56`) with tap-to-expand.
- Fixed UI strings, verbatim:
  - `Pieces sealed: N ✔`
  - `Anchoring…` / `Anchored ✔` / `Saved locally — will anchor when online`
  - `✅ Authentic — Unchanged since {IST time}`
  - `❌ Altered — Hash mismatch detected`
  - `Chunk {i+1} ({mm:ss}–{mm:ss} elapsed) does not match`
  - `Whole-file mismatch`
  - `Chunk count mismatch: expected {N}, found {M}`
  - `Anchor record lists chunks not in this pack`
  - `Anchor record disagrees with this pack at chunk {i+1}`
  - Whenever `anchor.status !== 'MATCH'`, show `No independent time record matched this pack.`; for `PARTIAL`, show `k of N chunks anchored`.
- Export is disabled until all 3 pen-drive checklist items are ticked.
- No modals or pop-ups after permissions are granted.

## 7. Execution Hygiene

- No `// TODO` stubs, placeholder strings, placeholder crypto, fake hashes, or mocked verification in production code. Test fixtures are the only place for synthetic data.
- Make the smallest diff that satisfies the task. No drive-by refactors and no speculative abstractions.
- After every change, run `npx tsc --noEmit` (must be clean) and `npm test`. Fix broken imports before finishing.
- Add or update Vitest tests when touching `lib/crypto.ts`, `lib/verify.ts`, `lib/export.ts`, or `lib/pdf.ts`.
  - `crypto.test.ts`: golden vectors.
  - `verify.test.ts`: tamper matrix. No mutation may ever produce a false `AUTHENTIC`.
  - `pdf.test.ts`: page count, footer on every page, banned phrases, Pages 2–3 identical across states.
- Before finishing, run these audits:
  - `grep -Rn "fetch(" lib components app` returns only `lib/anchor-client.ts`.
  - Audit requests with a body or cross-origin; grep for `sendBeacon|XMLHttpRequest|WebSocket|EventSource`.
  - `grep -Rn "subtle.digest" lib app components` returns only `lib/crypto.ts`.
  - The banned-phrase grep returns no hits outside the tests' banned list.
- Use the file paths in `docs/ARCHITECTURE.md` §10 exactly. The top-level allowlist includes `app/`, `components/`, `lib/`, `public/`, `supabase/`, `scripts/`, `demo-backup/`, `docs/`, `.github/`, and `.env.example`. Don't create other top-level folders or screens. Include `lib/device.ts` and `lib/anchor-store.ts` as specified.
- When asked for something out of scope, refuse it and name the spec section that forbids it.
