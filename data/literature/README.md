# Published heavy metal measurements (Bangladesh)

Every number in `heavy_metals_bd.json` was copied by hand from the table named in its `ref` field, in the open access full text linked in `sources[].url`. Nothing was estimated, averaged or rounded.

How to read it
- Values are mg/kg dry weight. `mean`, `min`, `max` and `sd` appear only where the paper printed them.
- Locations: none of the papers publish per sample coordinates. Mapped rows sit at the centre of the study area the paper states, and carry `approx_location: true`. Rows with `lat: null` are shown in tables only.
- Control rows (`control: true`) are the papers' reference soils.
- Arsenic and mercury from Rahman et al. (2012) are left out: the reported means (As 4,073 and Hg 486.6 mg/kg) are far outside other Dhaka studies and the table extraction was not clean enough to confirm them.
- `limits.json` holds guideline values exactly as the papers print them. These are secondary citations.

To add a study: copy values from one table, add the source with its DOI, and run `npm test` (the validator in `lib/literature/metals.ts` rejects rows without a known source and reference).
