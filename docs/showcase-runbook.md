# ICECE 2026 showcase runbook (BUET, 10–12 Dec)

Freeze: **Dec 9, 12:00**. After it, fix showstoppers only. Run `npx tsx scripts/preflight.mts <deployed-url>` before every session; it is read-only.

## Before the freeze (needs a person, not code)
- [ ] Apply the two migrations to **staging first** (PK check in the header of `20261207000000_field_team.sql`), create the private `field-photos` bucket + storage policies, then production. Not applied yet.
- [ ] Create staff accounts: `scripts/create-staff.mts` (one supervisor, two field workers). Write credentials on paper, not in the repo.
- [ ] Record saved runs per `docs/demo-replays.md` (Demo 1 → `biotic.json`, Demo 2 → `abiotic.json`), commit, then remove `NEXT_PUBLIC_ENABLE_REPLAY_CAPTURE`.
- [ ] Deploy. On the host set `SKIP_SURVEY_GATE=true`. Open the deployed URL on two phones over **mobile data**.
- [ ] Offline drill: network off → Demo 1 → Run scan → offline message → "Show saved run" shows the amber banner. Same for Demo 2.
- [ ] Screen recording of the full script below (laptop **and** USB). Phone hotspot charged. Demo accounts written down.

## Script (3–4 min, two devices + laptop)
1. **Farmer phone** — Demo 1 scan → verdict. Point at the cause and the "why" bullets; explain why spraying is blocked/advised.
2. **Field-worker phone** — New observation: photo, GPS, severity → submitted.
3. **Supervisor laptop** — Review queue → Verify. The pin turns verified on the coverage map.
4. **Field worker** — Blind-label a farmer scan, then the model's verdict is revealed. Say: "This is how we collect ground truth to measure accuracy honestly."
5. **Close** — measured vs. not yet measured: accuracy on field data is pending; we quote no accuracy number.

## If something fails live
| Symptom | Do |
|---|---|
| Scan fails / slow | Wait for the message (15 s "still working", 45 s stop). Click **Show saved run**; say plainly "this is a saved run from <date>". |
| Map tiles blank | Toggle Map ⇄ Satellite; else continue, the pins and legend still show. |
| Field page error | "Try again"; the observation form keeps its content on submit failure. |
| No internet | Hotspot; else play the recording. |

## What we may claim (must match the app and the data)
- OK: the system combines the leaf photo with weather, soil and nearby-factory evidence; saved runs and demo/seeded data are always labelled as such; field data is collected with blind labelling.
- OK (cited, verify the paper before the poster is printed): image-only models can drop sharply outside their training set: 99.35% → 31.4% (Mohanty et al., 2016), as shown on the home page.
- NOT OK: any accuracy, precision or "farmers helped" number for AgroSentinel unless it comes from the database or `npm run eval` (`eval/results/` is empty right now).
- Known open items to stay honest about: ecogrid zone data is demo/synthetic; demo markers are fixed example positions; migrations/staff data exist only once applied.
