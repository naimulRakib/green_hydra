# AgroSentinel evaluation protocol

Every result reported in the paper or at the congress must come from a file in `eval/results/` produced by:

```bash
npm run eval -- --manifest eval/data/<file>.jsonl --mode predictions   # score the live system's outputs
npm run eval -- --manifest eval/data/<file>.jsonl --mode fusion        # ablation of the evidence-fusion differential
```

Each results file records the git commit, a hash of the manifest, the number of cases, and where the labels came from. If a number isn't in one of these files, it doesn't get reported.

`eval/data/` is git-ignored because it holds farmer locations and images. Store it on the team drive and only publish anonymised versions.

## 1. What a case is

One plant problem at one location and date:

| Field | Required | Notes |
|---|---|---|
| `id` | yes | stable id, e.g. `SAV-2026-0012` |
| `label` | yes | `biotic`, `chemical` or `metal`, as decided by the reference standard (section 3) |
| `label_source` | yes | `agronomist_panel`, `lab_icpms`, `lab_xrf`, `lab_culture` or `public_dataset:<name>` |
| `pred`, `probs` | predictions mode | the system's output for this case (`/api/diagnose` → `differential_shadow.decision` / `.posterior`, or the main verdict) |
| `evidence` | fusion mode | `FusionEvidence` object (see `lib/scoring/fusion.ts`) |
| `synthetic` | no | `true` makes the runner refuse the row unless you pass `--allow-synthetic`, which is for pipeline tests only |

## 2. Data tiers (do the earlier tiers first)

1. **Tier A (before the congress).** 30–80 field cases from Savar, Gazipur and Ashulia, photographed with GPS and date through the app. Add public biotic images only if their licence allows research use.
2. **Tier B.** Two agronomists label every Tier A case **blind**: they see the photo and field notes but not the system's output. Report Cohen's κ between them (`cohenKappa` in `lib/eval/metrics.ts`). Disagreements go to a third rater or to a lab result.
3. **Tier C.** 20–40 soil and irrigation-water samples tested by XRF or ICP-MS through a partner lab, such as BAU Soil Science, DU Soil, Water & Environment, or BCSIR. These give the true `metal` labels and are needed to calibrate the metal weights.

## 3. Reference standard (ground truth)

- `metal`: lab soil or water value above a stated guideline, with the guideline and value recorded in the case notes.
- `biotic`: pathogen signs confirmed (hand lens or microscope) or a lab culture, plus agreement of the agronomist panel.
- `chemical`: the panel agrees on injury consistent with air pollutants or spray drift and records why (several species affected, sudden onset, gradient from a source, no signs).
- If the reference standard can't decide, the case goes in a separate `mixed/unknown` list. Never force a label.

## 4. What to report

From the results file:
- n per class
- accuracy and macro-F1 with bootstrap 95% CIs
- FP_biotic: the share of abiotic cases called biotic, which is the error that causes unnecessary fungicide
- abstain rate and selective accuracy
- ECE (calibration)
- the confusion matrix
- for fusion mode, each ablation row

Small honest numbers are fine. A real N=60 with wide confidence intervals is a valid pilot result.

## 5. Things that are NOT evidence

- `simulation/generate_synthetic_datasets.js` output, because it comes from `Math.random()`.
- Model outputs saved back into the database. Those are inference, not ground truth, and the pipeline no longer reads them as evidence.
- `BENCHMARK_*.md` and `benchmark.md` numbers from before November 2026. They aren't backed by runs.
