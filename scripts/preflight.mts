// Read-only pre-showcase check. Touches no database and prints no secret values.
//   npx tsx scripts/preflight.mts [https://deployed-url]
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { parseReplay } from '../lib/scanDisplay'

let bad = 0
const ok = (m: string) => console.log('  ok   ', m)
const fail = (m: string) => { bad++; console.log('  FAIL ', m) }
const warn = (m: string) => console.log('  warn ', m)

console.log('Demo images')
for (const f of ['public/demo_biotic_leaf.jpg', 'public/demo_abiotic_leaf.jpg']) existsSync(f) ? ok(f) : fail(`${f} missing`)

console.log('Saved runs (docs/demo-replays.md)')
for (const f of ['biotic', 'abiotic']) {
  const p = `public/demo/replays/${f}.json`
  if (!existsSync(p)) { fail(`${p} missing: record it on the final build`); continue }
  try { parseReplay(JSON.parse(readFileSync(p, 'utf8'))) ? ok(p) : fail(`${p} is not a valid capture`) }
  catch { fail(`${p} is not JSON`) }
}

console.log('Must be OFF in the demo build')
const env = existsSync('.env.local') ? readFileSync('.env.local', 'utf8') : ''
const has = (k: string, v?: string) => new RegExp(`^${k}=${v ?? ''}`, 'm').test(env)
has('NEXT_PUBLIC_ENABLE_REPLAY_CAPTURE', 'true') ? fail('NEXT_PUBLIC_ENABLE_REPLAY_CAPTURE=true (remove it)') : ok('replay capture button disabled')

console.log('Eval numbers')
const evalDir = 'eval/results'
existsSync(evalDir) && readdirSync(evalDir).length
  ? ok(`${evalDir} has files: only quote numbers found there`)
  : warn('no eval/results: say "accuracy not yet measured", quote no accuracy number')

const url = process.argv[2]
if (url) {
  console.log(`Deployed host ${url}`)
  for (const path of ['/', '/login', '/demo_biotic_leaf.jpg', '/demo/replays/biotic.json']) {
    try {
      const r = await fetch(url.replace(/\/$/, '') + path, { redirect: 'manual', signal: AbortSignal.timeout(15000) })
      r.status < 400 || (r.status >= 300 && r.status < 400) ? ok(`${path} → ${r.status}`) : fail(`${path} → ${r.status}`)
    } catch (e) { fail(`${path} unreachable (${(e as Error).message})`) }
  }
  warn('Also confirm on the host: SKIP_SURVEY_GATE=true is set, so the demo farmer is not blocked by the survey gate')
}
console.log(bad ? `\n${bad} problem(s)` : '\nAll checks passed')
process.exit(bad ? 1 : 0)
