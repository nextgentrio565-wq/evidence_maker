# docs/specs.md — Evidence_maker (Tamper-Evident Witness)

**Positioning:** "e-Sakshya for Citizens"  
**Build window:** 24–36 hours · **Status:** Single source of truth for scope

## 1. Product Mission & Legal Guardrail

**Mission:** Let an ordinary Indian citizen record video on a phone browser, have it cryptographically sealed as it is recorded, and export an Evidence Pack that is ready for a Bharatiya Sakshya Adhiniyam (BSA) 2023 Section 63(4)(c) certificate.

**Legal guardrail (strict, applies to all UI copy, PDFs, and demo narration):**

- The app makes evidence Section 63-ready and easier to collect and verify.
- The app does NOT guarantee court admissibility. Only a court decides admissibility.
- The app is not legal advice and does not replace a lawyer or a forensic expert.
- Prohibited phrases: "court-proof", "legally valid", "guaranteed admissible", "certified by law".
- Required footer on every exported PDF page: "Prepared to assist compliance with BSA 2023 s.63. Admissibility is decided solely by the court."

**What the app actually does:**

- Captures SHA-256 hashes of each 5-second chunk at the moment of recording.
- Chains the hashes so any edit, reorder, or deletion breaks the chain.
- Anchors hashes and timestamps to an external endpoint (a time proof independent of the user's device).
- Auto-fills Part A (party/custodian) of the uniform central BSA Schedule.
- Encloses the hash report and a clean, blank Part B (expert) template.

## 2. Privacy Boundary (Non-Negotiable)

- Raw video bytes never leave the device. No upload, no cloud video storage. User-Agent, device make/model and state selection are never sent as application data; standard HTTP metadata is visible to the host and is not stored in the anchor table.
- The anchor endpoint receives only this payload per chunk:

```json
{ "case_id": "string", "chunk_index": 0, "chunk_hash": "hex64", "chained_hash": "hex64", "timestamp": "ISO-8601" }
```

- GPS coordinates are stored locally and printed in the PDF. They are not sent to the anchor endpoint.
- Hashing algorithm, concatenation order, and encoding are defined only in `docs/ARCHITECTURE.md`. The Recorder and the Public Verifier must use the identical implementation. No silent changes.

## 3. Screens (Exactly Three)

### Screen 1: Record

| Element | Requirement |
| --- | --- |
| One-tap start | Single large button. Requests camera + mic (+ GPS) permission on first tap. Microphone denial shows an inline permission message. |
| Seal existing file | Secondary button opens a local file picker for existing videos or photos. Seal in 8 MiB chunks without uploading media; reject empty, unsupported, or over-60-MB files inline. |
| Live preview | Rear camera by default. |
| Chunk sealing counter | Text: `Pieces sealed: N ✔`. At stop time `t` seconds, the sealed chunk count is `⌈t/5⌉`; a non-empty final partial chunk is sealed. |
| Silent GPS + IST stamp | GPS is captured once at start (`gps_start`); per-chunk `gps` is reserved and null. Display the IST stamp as small, non-intrusive text (`IST 16:32:08`). No pop-ups after permission is granted. |
| Anchor indicator | Live status per chunk: `Anchoring…` → `Anchored ✔`. If the network is down: `Saved locally — will anchor when online` (queued in IndexedDB, retried). |
| Stop | Single button. Finalises the case, seals the last partial chunk, and routes to Screen 2. |

**Acceptance:** Stopping at `t` seconds yields `⌈t/5⌉` chunks. Demo: stop at about 8 seconds → `Pieces sealed: 2 ✔`.

### Screen 2: Case Library & Export

| Element | Requirement |
| --- | --- |
| Case list | Cases from IndexedDB, newest first. Each shows date, IST time, duration, chunk count. |
| Imported case note | Imported files show: `Imported from existing storage — integrity is proven since sealing, not original capture.` |
| Hash-chain visual | One 🔒 block per chunk linked by arrows (`🔒 → 🔒 → 🔒`). Tap a block to see its chunk index and truncated hash. |
| Anchor proof | Plain-language line: `Anchored at 4:32 PM IST`. Shows `Not yet anchored` if the queue is pending. |
| Storage note | Show: `Export soon; browser storage can be cleared.` |
| Pending anchor warning | Warn before Export if any chunk is `PENDING`; export must not imply that all chunks are independently anchored. |
| Safe Pen-Drive Export Guide | 3-step checklist, all items shown, all must be ticked before the Export button enables (see below). |
| State cover-sheet dropdown | 4 options: Delhi, Maharashtra, Karnataka, Madhya Pradesh. Default: Delhi. |
| Export Evidence Pack button | Generates the Evidence Pack (see §5). |

**Safe Pen-Drive Export Guide (zero-alteration checklist):**

1. Copy, don't send. Copy the original video file and the Evidence Pack to a pen-drive using your phone's file manager or a computer.
2. Never use WhatsApp, Telegram, or social media to share the original. They compress and re-encode video, which changes the hash and breaks verification.
3. Don't edit, trim, filter, rename-convert, or "share to save". Hand over the pen-drive with files exactly as exported. Keep a second copy.

Playback note: play the exported video in Chrome or VLC.

**Evidence Pack contents (ZIP):**

- `evidence_<case_id>.<webm|mp4|mov|jpg|jpeg|png|webp>` (original media, unmodified)
- `manifest.json` (schema per `docs/ARCHITECTURE.md`)
- `BSA_Section63_Evidence_Pack.pdf` (3 pages, see §4)

### Screen 3: Public Verify Page

- Zero login. Public route, usable by police, lawyers, and judges.
- Drag-and-drop zone accepts either:
  - (a) the Evidence Pack ZIP, or
  - (b) raw video + `manifest.json` (two files).
- Verification runs entirely in the browser. The video is never uploaded.
- Verifier re-hashes each chunk and recomputes the chain using the `docs/ARCHITECTURE.md` formula, then compares with the manifest. It may also query the anchor endpoint to confirm the anchored hashes match.
- Imported manifests show: `Imported from existing storage — integrity is proven since sealing, not original capture.` Imported chunk mismatches use byte offsets rather than elapsed video times.

**Outputs (exactly two):**

| Result | Display |
| --- | --- |
| Pass | ✅ Authentic — Unchanged since [IST Time] |
| Fail | ❌ Altered — Hash mismatch detected |

**Fail detail (required):**

- If the file is chunk-verifiable: show the first mismatching chunk index and its elapsed range (e.g., `Chunk 3 (00:10–00:15 elapsed) does not match`), plus expected vs. found hash (truncated, expandable to full).
- If chunk boundaries cannot be matched (e.g., re-encoded or trimmed file): show `Whole-file mismatch` with expected vs. found full-file hash.
- Missing/extra chunks must be reported as `Chunk count mismatch: expected N, found M`.
- If an anchor record lists indexes beyond this pack, show `Anchor record lists chunks not in this pack`.
- For `ANCHOR_MISMATCH`, show `Anchor record disagrees with this pack at chunk {i+1}`.
- Whenever `anchor.status !== 'MATCH'`, show `No independent time record matched this pack.` For `PARTIAL`, also show `k of N chunks anchored`.

**Wording rule:** ✅ Authentic means the file is byte-identical to what was sealed. It does not mean the content is true or admissible. A one-line note under the result states this.

## 4. BSA Section 63(4)(c) PDF Specification

Generated client-side with jsPDF. A4. Three pages for typical demo recordings (<=10 chunks); the hash report spills cleanly beyond that. No network call.

### Page 1: Cover Sheet

Label: `Cover sheet (template, not a court form)`.

- Cause-title header driven by the state dropdown:

| State | Header |
| --- | --- |
| Delhi | IN THE HIGH COURT OF DELHI / IN THE COURT OF ______, DELHI |
| Maharashtra | IN THE HIGH COURT OF JUDICATURE AT BOMBAY / IN THE COURT OF ______, MAHARASHTRA |
| Karnataka | IN THE HIGH COURT OF KARNATAKA / IN THE COURT OF ______, KARNATAKA |
| Madhya Pradesh | IN THE HIGH COURT OF MADHYA PRADESH / IN THE COURT OF ______, MADHYA PRADESH |

- Blank lines: Case/FIR No., Petitioner/Complainant, Respondent/Accused.
- Title: `ELECTRONIC EVIDENCE — CERTIFICATE UNDER SECTION 63(4)(c), BSA 2023`
- Local help reference (state-specific, from a static 4-entry constant): National Women Helpline 181, Emergency 112, National Cyber Crime Helpline 1930, plus a verified state cyber-cell line/portal for the selected state. Values live in a single `STATE_CONFIG` constant with official source URL comments. A human must verify and supply values before PDF implementation; omit any unverified state's cyber-cell line and print national helplines only. Never print placeholder text.
- Guardrail footer (see §1).

### Page 2: Uniform Central BSA Schedule, Part A

The certificate format is identical for all states. Only Page 1 changes by state.

Caption: `To be filled by the Party`.

**Auto-filled:**

| Field | Source |
| --- | --- |
| Device Type | Mobile/Browser |
| Make/Model | Captured with `captureDevice()` using high-entropy model data when available; editable text input on export screen as fallback |
| SHA-256 Hash Value | Whole-file hash (per `docs/ARCHITECTURE.md`) |
| Hash algorithm | SHA-256 |
| Date | `DD/MM/YYYY` (IST) |
| Time | `HH:MM:SS` 24-hr IST |
| GPS Location | Lat/Long from recording; `Not captured` if denied |
| Device/time notice | `Date, time, GPS and device are reported by the recording device and are not independently verified.` |
| Statutory declaration | Exact statutory Schedule wording supplied by a human as constants. Copilot must never invent or paraphrase statutory wording. |

**Left blank (clean lines, hand-fillable):** Name, Father's/Spouse's Name, Address, IMEI/Serial No., Signature, Place, Date of signing.

### Page 3: Hash Report (enclosure) & Blank Part B

- **Top half:** Table of `#`, `Time range (elapsed)`, `Chunk SHA-256`, `Chained SHA-256`, `Anchored (Y/N + IST time)` for every chunk. Print each 64-character hash in full. Three pages for typical demo recordings (<=10 chunks); spills cleanly beyond that.
- **Bottom half:** Part B captioned `Expert`. Entirely blank and unedited: expert name, designation, qualification, Hash value, Hash algorithm, Device particulars, hash method used, declaration, signature lines. No auto-fill.

## 5. Data Contract (Pointer Only)

`docs/specs.md` defines what. `docs/ARCHITECTURE.md` defines how for: manifest JSON schema, chunk hashing, chain formula, whole-file hash, anchor API shape, IndexedDB schema. If a recorded WebM is concatenated from chunks, the whole-file hash must be computed over the exact exported bytes.

## 6. Hard Out-of-Scope (Do Not Build)

- User login / auth / accounts
- Cloud video storage or any video upload
- Native Android/iOS builds (web/PWA only)
- 28-state legal database (4 demo states only, cover sheet and helplines only)
- AI chatbot or AI analysis of footage
- Custom IoT or hardware
- Different Section 63 certificate formats per state (format is uniform)
- Additional screens, dashboards, settings pages, or onboarding flows
- Video editing, cloud sync, sharing links, notifications

Any request outside this list is rejected or flagged before implementation.

## 7. 90-Second Live Stage Demo: Acceptance Criteria

Run on a real phone plus a laptop. Each item is PASS/FAIL. The demo passes only if all are PASS.

**(a) Live recording (0:00–0:25)**

- [ ] One tap starts recording with no extra dialogs after permissions are pre-granted
- [ ] Stop at about 8 s; `Pieces sealed: 2 ✔` (at stop time `t`, chunk count is `⌈t/5⌉`)
- [ ] IST time is visibly stamped; GPS captured silently
- [ ] Anchor indicator reaches `Anchored ✔` for both chunks within 3s of each seal
- [ ] Stop routes to Screen 2 showing `🔒 → 🔒` and `Anchored at <time> IST`

**(b) Green verification of original (0:25–0:45)**

- [ ] Original file + manifest (or Evidence Pack) dropped on the Verify page
- [ ] Result appears in under 3s with anchor lookup started in parallel and bounded by a 2 s timeout: `✅ Authentic — Unchanged since [IST Time]`
- [ ] Network tab shows no video bytes uploaded

**(c) Red mismatch after judge tampers (0:45–1:10)**

- [ ] A judge trims, filters, or re-saves/re-sends via WhatsApp
- [ ] The altered file is dropped on the Verify page
- [ ] Result: `❌ Altered — Hash mismatch detected`
- [ ] Detail names the first failing chunk index + elapsed range (wall-clock IST may appear separately), or `Whole-file mismatch` if chunks can't be aligned
- [ ] No false green under any alteration tried

**(d) PDF Evidence Pack export (1:10–1:30)**

- [ ] Pen-drive checklist shown; all 3 steps ticked, Export enabled
- [ ] State switched (e.g., Delhi → Maharashtra) and Page 1 header + helpline visibly change
- [ ] ZIP downloads with video, `manifest.json`, and PDF
- [ ] PDF is 3 pages for typical demo recordings (<=10 chunks): cover sheet, pre-filled Part A with blank personal fields, hash report + blank Part B; longer reports spill cleanly
- [ ] Page 2 hash equals the hash the Verify page reports for the same file
- [ ] No copy anywhere claims "guaranteed admissible"

**Global fail conditions (any one fails the demo):** video bytes leave the device; Recorder and Verifier disagree on a hash for an unmodified file; any extra screen appears; any admissibility guarantee appears in UI or PDF.

## 8. Implementation & Human-Validation Risks

- **Chunk verifiability:** The sealing and verification rules are defined in `docs/ARCHITECTURE.md`. MediaRecorder timeslice chunks are not independently playable; the exported video must be the exact ordered concatenation of chunk bytes. Verify fragmented-MP4 concatenation on the target device before relying on Safari/MP4.
- **Anchor endpoint trust:** The hash-only anchor is an external timestamp record, not a notary or trusted timestamping authority. The implementation and PDF must preserve that distinction; an unavailable anchor is not an independent time match.
- **State helplines and statutory wording:** A human must verify state cyber-cell values from official sources and provide source URL comments before PDF implementation. Omit any unverified state's cyber-cell line and print national helplines only. Exact statutory Schedule wording must be supplied by a human as constants; Copilot must not invent or paraphrase it.
