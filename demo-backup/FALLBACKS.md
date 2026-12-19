# Demo fallbacks

- **Camera or permission failure:** skip live recording; verify the prepared Evidence Pack, then export a pre-recorded case already stored in the demo phone's IndexedDB.
- **Venue Wi-Fi failure:** use a phone hotspot. If unavailable, open `/verify` before disconnecting and do not reload; alternatively run `npm run build && npm start` locally. Offline verification can still check file integrity, but the anchor is `UNREACHABLE` and is not an independent time match.
- **Total failure:** play `screen-recording-demo.mp4` if a human has recorded one; this repository does not include a fabricated screen recording.
- **Before the demo:** pre-grant camera, microphone, and GPS permissions on the phone; keep it on the deployed HTTPS URL; preserve the pristine pack and keep generated tamper fixtures separate from it.
- **Anchor-rewrite test:** only run the consistent-manifest rewrite while the original anchor service is reachable; without a reachable anchor, it cannot demonstrate the expected anchor mismatch.
