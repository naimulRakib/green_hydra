/**
 * Submit this week's survey for the demo farmer's plots that have none yet,
 * through the same submit_survey function the weekly-survey form calls,
 * signed in as the demo farmer. So the plot profiles, the "survey done this
 * week" badges and the Risk tab update exactly as after a real submission.
 *
 *   DEMO_EMAIL=... DEMO_PASSWORD=... \
 *   node --env-file=.env.local scripts/submit-demo-week-surveys.mts [--dry]
 *
 * The answers are demo answers for December (Boro seedbed, cold and foggy,
 * kiln season), chosen from the form's own options. They belong to the demo
 * account only and are not field data from a real farmer.
 * A plot that already has a survey this week is left alone.
 */
import { createClient } from '@supabase/supabase-js'

type Answers = Record<string, string | string[]>

const PLOTS: { land_id: string; name: string; answers: Answers }[] = [
  {
    // Industrial fringe: kiln smoke, untreated canal water
    land_id: 'da37c2c9-0dc9-4775-93b3-ca3955e20aa3',
    name: 'Savar Plot A',
    answers: {
      crop_type: 'rice_boro', crop_variety: 'brri_28', crop_stage: 'seedbed', previous_crop: 'rice_aman',
      soil_texture: 'clay_loam', soil_drainage: 'drains_1day', soil_color: 'light_brown',
      soil_compaction: 'slightly_hard', algae_on_soil: 'none', root_appearance: 'light_brown',
      yellowing_pattern: 'tip_burn', organic_input: 'sometimes', fertilizer_pattern: 'urea_tsp',
      lime_gypsum_use: 'never', monoculture_years: '5_10_years', yield_trend: 'slightly_decreasing',
      water_source: 'canal_govt', water_availability: 'seasonal_shortage', water_color: 'dark_brown',
      water_odor: 'chemical', water_deposits: 'oily_film', water_taste: 'metallic', fish_kill: 'yes_once',
      arsenic_test: 'not_tested', irrigation_frequency: 'every_2_3_days',
      leaf_condition: 'yellow_tips', stem_condition: 'healthy', plant_height: 'shorter',
      pests_seen: ['none'], diseases_seen: ['none'], pest_damage_level: 'trace', pest_hotspot: 'edges',
      beneficial_insects: 'spider', pesticide_used: 'no', weekly_weather: 'cold_foggy',
      smoke_exposure: 'often', smoke_source: ['brick_kiln'], smoke_distance: '2_5km',
      canal_pollution: 'yes_untreated', canal_distance: '100_500m', neighbor_problem: 'many_neighbors',
      neighbor_spray: 'no', land_nearby: ['other_farm', 'canal', 'road'], extreme_event: ['none'],
    },
  },
  {
    // Clean plot: deep tube-well, no smoke, early blast spots in the seedbed
    land_id: '7f9b1c20-a1b2-4c3d-8e4f-0123456789ab',
    name: 'Dhamrai Eco-Rice Field',
    answers: {
      crop_type: 'rice_boro', crop_variety: 'brri_29', crop_stage: 'seedbed', previous_crop: 'rice_aman',
      soil_texture: 'silty', soil_drainage: 'drains_6hrs', soil_color: 'dark_brown',
      soil_compaction: 'normal', algae_on_soil: 'none', root_appearance: 'white_healthy',
      yellowing_pattern: 'none', organic_input: 'regular_compost', fertilizer_pattern: 'balanced_npk',
      lime_gypsum_use: 'lime_sometimes', monoculture_years: 'less_3', yield_trend: 'same',
      water_source: 'deep_tubewell', water_availability: 'adequate', water_color: 'clear',
      water_odor: 'none', water_deposits: 'none', water_taste: 'normal', fish_kill: 'no',
      arsenic_test: 'safe', irrigation_frequency: 'every_2_3_days',
      leaf_condition: 'brown_spots', stem_condition: 'healthy', plant_height: 'normal',
      pests_seen: ['none'], diseases_seen: ['blast'], pest_damage_level: 'light', pest_hotspot: 'patches',
      beneficial_insects: 'multiple', pesticide_used: 'no', weekly_weather: 'cold_foggy',
      smoke_exposure: 'none', smoke_source: ['none'], smoke_distance: 'more_5km',
      canal_pollution: 'no', canal_distance: 'not_applicable', neighbor_problem: 'few_neighbors',
      neighbor_spray: 'no', land_nearby: ['other_farm', 'pond'], extreme_event: ['none'],
    },
  },
]

const dry = process.argv.includes('--dry')
const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
const email = process.env.DEMO_EMAIL
const password = process.env.DEMO_PASSWORD
if (!url || !anon || !email || !password) {
  console.error('✗ Need NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, DEMO_EMAIL, DEMO_PASSWORD')
  process.exit(1)
}

const sb = createClient(url, anon, { auth: { persistSession: false } })
const { data: auth, error: authErr } = await sb.auth.signInWithPassword({ email, password })
if (authErr || !auth.user) { console.error(`✗ Sign-in failed: ${authErr?.message}`); process.exit(1) }
const farmerId = auth.user.id

for (const p of PLOTS) {
  const { data: status, error: stErr } = await sb.rpc('check_survey_status', { p_farmer_id: farmerId, p_land_id: p.land_id })
  if (stErr) { console.error(`✗ ${p.name}: ${stErr.message}`); continue }
  if (status?.has_survey) { console.log(`- ${p.name}: already has this week's survey, left alone`); continue }
  if (dry) { console.log(`~ ${p.name}: would submit ${Object.keys(p.answers).length} answers`); continue }
  const { data, error } = await sb.rpc('submit_survey', { p_farmer_id: farmerId, p_land_id: p.land_id, p_answers: p.answers })
  if (error) { console.error(`✗ ${p.name}: ${error.message}`); continue }
  console.log(`✓ ${p.name}: saved for week ${data?.week_number}`)
}
await sb.auth.signOut()
