1. Unzip a pristine, successful Evidence Pack outside this folder; generate pairs with `node --experimental-strip-types scripts/make-tamper-fixtures.mjs <unzipped-pack> <empty-fixture-output>` (requires ffmpeg).
2. Open `/verify` while online; for an offline run, wait for the page to load before disconnecting and never reload it (or use `npm run build && npm start` locally).
3. Drop the pristine pack to verify it; T5 is the untouched video and manifest pair and should remain byte-identical.
4. Drop each generated fixture's video and `manifest.json` pair on `/verify`; run T8 only while the original anchor records are reachable.
5. Record only observed results in `docs/tasks.md`; this folder intentionally contains no fabricated recording or demo PASS results.
