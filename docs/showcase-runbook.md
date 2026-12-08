# ICECE 2026 showcase runbook (BUET, 10 to 12 Dec)

Freeze: **Dec 9, 12:00**. After it, fix showstoppers only. Run `npx tsx scripts/preflight.mts <deployed-url>` before every session. It is read only.

## Before the freeze (needs a person, not code)
- [x] Apply the migrations (done Dec 8: `apply-all.sql` run in the Supabase SQL editor; tables, functions and the private `field-photos` bucket confirmed).
- [x] Create staff accounts (done Dec 8). Demo accounts, all with password `12345678`, shown in the Examiner login box on `/login`:
  - `supervisor@agrosentinel.demo` (supervisor)
  - `worker1@agrosentinel.demo` and `worker2@agrosentinel.demo` (field workers, zones `dhaka-savar` and `dhaka-keraniganj`, where the demo farmer's plots are)
  Staff land on `/field` after login. These are public demo logins: after the showcase, deactivate them (`is_active = false`) or change the passwords.
- [x] Record saved runs (done Dec 8 on commit 14459db's build, English output): `public/demo/replays/biotic.json` (Demo 1: rice blast, spraying advised, 75%) and `abiotic.json` (Demo 2: "Not sure yet", 25%). The capture button is not in the demo build. "Show saved run" appears only when a file loads, and works offline if the demo image was picked while online.
- **Demo 2 depends on that week's wind.** The verdict combines the photo with 7 days of real hourly wind. On Dec 8 the wind blew the Aminbazar kiln smoke away from the plot (4 hours of exposure), so the system did not blame the factory and said "Not sure yet". Say exactly that if it happens live: the system refuses to blame a factory the smoke did not reach. If you need the pollution result, show the saved run only if it says so, never claim it is live.
- Demo records written on Dec 8 for the video (delete after the showcase if wanted): 4 scans by farmer1 (2 retakes after the English fix), 1 field report by worker1 (verified by the supervisor) and 2 blind labels, all field rows flagged `is_demo = true`, notes say "Demo recording". Eval reads `scripts/eval` manifests, not these rows.
- [ ] Deploy. On the host set `SKIP_SURVEY_GATE=true`. Open the deployed URL on two phones over **mobile data**.
- [ ] Offline drill: network off, Demo 1, Run scan, offline message, "Show saved run" shows the amber banner. Same for Demo 2.
- [ ] Screen recording of the full script below (laptop **and** USB). Phone hotspot charged. Demo accounts written down.

## Slow network check (Dec 8, local production build)
Every page was loaded on emulated Fast 3G (562.5 ms RTT, 1.6 Mbps down) with a 4x slower CPU, at phone width: no errors, no failed requests, no loading state left after the page settled. First content in about 0.6 s on every page except the home page (1.7 s); fully settled in 2.4 to 4.9 s. These are local numbers; repeat on the deployed URL over mobile data.

## Script (4 to 5 min, two phones and a laptop)
1. **Farmer phone.** Demo 1 scan, then the verdict. Point at the cause and the "why" bullets, and explain why spraying is blocked or advised. Scroll to **Scan history**: real scans first, then the illustrative season in a closed panel, labelled on every row.
2. **Field worker phone.** New observation: photo, GPS, severity, submitted.
3. **Supervisor laptop.** Review queue, Verify. The pin turns verified on the coverage map.
4. **Field worker.** Blind label a farmer scan, then the model's verdict is revealed. Say: "This is how we collect ground truth to measure accuracy honestly."
5. **Laptop, `/research`.** Walk the research flow diagram from photo to eval. Then the heavy metal pipeline: tick evidence in the calculator and show the score move with the same weights as the code. Each step links to the exact line on GitHub. Say: "The score is a risk indicator. The measured values are the published ones on the map."
6. **Laptop, `/data`.** Pick a partner role and run the live feed (needs a signed in account). Show JSON, then CSV. Point out: only consenting farmers, no names, no coordinates, and the key never reaches the browser. Then the raw soil table and one worked example.
7. **Close.** Measured vs. not yet measured: accuracy on field data is pending, and we quote no accuracy number.

## If something fails live
| Symptom | Do |
|---|---|
| Scan fails or is slow | Wait for the message (15 s "still working", 65 s stop). Click **Show saved run** only if the replay files are committed, and say plainly "this is a saved run from <date>". Otherwise play the recording. |
| Map tiles blank | Use the basemap toggle; else continue, the pins and legend still show. |
| Live feed on `/data` fails | Show the sample shape on the page and the curl example; say the live call needs the database. |
| Field page error | "Try again". The observation form keeps its content on submit failure. |
| No internet | Hotspot; else play the recording. |

## What we may claim (must match the app and the data)
- OK: the system combines the leaf photo with weather, soil and nearby factory evidence. Saved runs and demo or seeded data are always labelled as such. Field data is collected with blind labelling.
- OK: the heavy metal map shows published soil measurements from three peer reviewed studies, each with a DOI on the map: Mizan et al. 2023 (Heliyon, Savar tannery, Table 1), Ahmed et al. 2022 (Toxicology Reports, Hazaribagh, Table 3) and Rahman et al. 2012 (Applied Sciences, DEPZ). Nine site rows in `data/literature/heavy_metals_bd.json`. Site positions are approximate and say so.
- OK: the heavy metal score is a weighted sum of verified reports, zone arsenic, known metals and survey answers, capped at 1.0. It is not a measurement of the farmer's soil. The `/research` page shows the weights and links each to the code; a test fails if the page and the code drift apart.
- OK: the partner feed only includes farmers who gave consent, and holds no names or exact coordinates.
- OK (cited, verify the paper before the poster is printed): image only models can drop sharply outside their training set: 99.35% to 31.4% (Mohanty et al., 2016), as shown on the home page.
- OK (measured, Lighthouse 12 mobile, production build, 2026-12-07): accessibility 100 on `/research`, `/data` and the dashboard Risk tab. See the table in `docs/plans/icece-2026.md`.
- NOT OK: any accuracy, precision or "farmers helped" number for AgroSentinel unless it comes from the database or `npm run eval` (`eval/results/` is empty right now).
- NOT OK: calling the illustrative scan season real scans, or the heavy metal score a soil test.
- Known open items to stay honest about: ecogrid zone data is demo or synthetic; demo markers are fixed example positions; staff and field data exist only once the migrations are applied; some database text (buyer names in `data_buyers`, alert messages, plot names) is still in Bengali or uses real organisation names, because Plan F did not write to the database.
