# Saved runs for the demo (backup if the venue internet fails)

A **saved run** is a real `/api/diagnose` response you recorded earlier, shown in place of a
live analysis. It is only ever shown when a person clicks "Show saved run" after a live demo
scan has failed, and it always carries an amber banner with the capture time:
"Saved run from <date>, not a live analysis". It is never swapped in silently, never offers
verify/reject, and never counts as a measured result.

## Record them (once, with working internet, on the final build)

1. Add `NEXT_PUBLIC_ENABLE_REPLAY_CAPTURE=true` to `.env.local` and restart `npm run dev`
   (or build). Optional: `NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA=$(git rev-parse --short HEAD)`.
2. Sign in as the demo farmer, open the scanner, click **Demo 1**, run the scan, wait for the verdict.
3. Click **Save this result as replay (developer)**. A file named `biotic.json` downloads.
4. Repeat with **Demo 2**; it downloads `abiotic.json`.
5. Put both in `public/demo/replays/` and commit them. **Do not edit them by hand.**
   `parseReplay()` (lib/scanDisplay.ts) refuses a file that is not exactly what the button writes.
6. Remove `NEXT_PUBLIC_ENABLE_REPLAY_CAPTURE` again. The button must not exist in the demo build.

## Check before the showcase
- Turn the network off, click Demo 1, Run scan: you should see the offline message, then
  "Show saved run" should open the biotic file with the amber banner.
- Do the same for Demo 2.
- If "No saved run is available" appears, the file is missing or malformed. Re-record it.
