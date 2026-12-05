import Link from 'next/link'
import Image from 'next/image'
import {
  ArrowRight, Camera, Users, Wind, Activity, Droplets, CloudRain,
  Map as MapIcon, Sprout, ClipboardList, Factory, Gauge, ScanSearch,
  Layers, Scale, ShieldCheck, Check,
} from 'lucide-react'
import { createClient } from './utils/supabase/server'

/* Copy on this page only states what the code does or what the project has not
   yet measured. No accuracy figure appears because none has been measured yet. */

const CLUES = [
  {
    icon: Camera, title: 'The leaf', ask: 'What does the damage look like?',
    biotic: 'Ringed or haloed spots; spores or ooze you can see',
    chem: 'Sharp bleached tips and edges, no spores',
    metal: 'Pale between the veins, stunted plants',
  },
  {
    icon: Users, title: 'The neighbours', ask: 'Are other plants hurt too?',
    biotic: 'Usually one crop or variety only',
    chem: 'Weeds and other crops show it as well',
    metal: 'Many species; sensitive crops first',
  },
  {
    icon: Wind, title: 'The wind', ask: 'Did wind carry factory air here this week?',
    biotic: 'Not related',
    chem: 'Strong exposure from a nearby source',
    metal: 'Weak link',
  },
  {
    icon: Activity, title: 'The timing', ask: 'How did it start?',
    biotic: 'Spreads and grows over days',
    chem: 'Sudden after an event, then stops',
    metal: 'Slow, and returns every season',
  },
  {
    icon: Droplets, title: 'Water and soil', ask: 'What do the canal and the soil say?',
    biotic: 'Nothing unusual',
    chem: 'Smoke or spray drift nearby',
    metal: 'Effluent canal or a lab report',
  },
  {
    icon: CloudRain, title: 'The weather', ask: 'Has it been warm and wet?',
    biotic: 'Humid, wet days favour fungus',
    chem: 'Calm air holds fumes near the ground',
    metal: 'Not a factor',
  },
] as const

const STEPS = [
  { icon: Camera, title: 'Photo and place', text: 'The farmer photographs the leaf. The app records where and when.' },
  { icon: Layers, title: 'Context added', text: 'Wind for the past 7 days, nearby factories, soil and water reports join the photo.' },
  { icon: Scale, title: 'Clues weighed', text: 'Each clue pushes toward disease, chemical injury or heavy metal. If clues disagree, the answer is "not sure".' },
  { icon: ShieldCheck, title: 'Clear verdict', text: 'A plain-language result, the reasons, and how to confirm it. Spray advice is blocked when pollution is likely.' },
] as const

const FEATURES = [
  { icon: MapIcon, title: 'Farm and factory map', text: 'See your plots, nearby factories and the plume direction on one map.', tab: 'overview' },
  { icon: Sprout, title: 'Land registry', text: 'Register each plot, its crop and its boundary once.', tab: 'land' },
  { icon: ClipboardList, title: 'Weekly field survey', text: 'Answer a few questions about water, smoke and neighbours. They feed every scan.', tab: 'survey' },
  { icon: ScanSearch, title: 'Diagnostic scan', text: 'Photograph a leaf and get a verdict with reasons and a way to confirm it.', tab: 'scan' },
  { icon: Factory, title: 'Pollution report', text: 'A summary of pollution-related scans and the sources behind them.', tab: 'pollution' },
  { icon: Gauge, title: 'Risk assessment', text: 'A farm health score and heavy-metal risk for each plot.', tab: 'risk' },
] as const

export default async function Home() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  const primary = user ? { href: '/dashboard', label: 'Open the dashboard' } : { href: '/signup', label: 'Create an account' }

  return (
    <div className="overflow-x-clip">
      {/* ═════════ HERO ═════════ */}
      <section className="relative border-b border-[var(--line)]">
        {/* wind lines: the air that reaches the field */}
        <svg className="pointer-events-none absolute inset-0 h-full w-full text-[var(--line-strong)] opacity-40" viewBox="0 0 1200 600" preserveAspectRatio="xMidYMid slice" aria-hidden>
          <g fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round">
            <path d="M-20 140 C 200 90, 380 190, 620 130 S 1000 70, 1240 150" />
            <path d="M-20 200 C 220 150, 400 250, 640 190 S 1020 130, 1240 210" />
            <path d="M-20 260 C 240 210, 420 310, 660 250 S 1040 190, 1240 270" />
          </g>
        </svg>

        <div className="container-x relative grid items-center gap-10 py-12 sm:py-16 lg:grid-cols-[1.05fr_.95fr] lg:gap-14 lg:py-20">
          <div className="grid gap-6">
            <p className="eyebrow">Crop diagnosis for industrial belts · Savar, Gazipur, Ashulia</p>
            <h1 className="font-[family-name:var(--font-display)] text-[clamp(2.4rem,6.2vw,4.1rem)] font-bold leading-[1.04] tracking-[-0.02em]">
              Disease, chemical burn, or heavy metal?
            </h1>
            <p lang="bn" className="text-lg font-medium text-[var(--ink-3)]">রোগ, রাসায়নিক পোড়া, নাকি ভারী ধাতু?</p>
            <p className="max-w-xl text-[17px] leading-relaxed text-[var(--ink-2)]">
              Near factories, damage from polluted air and soil looks like fungus, so farmers spray fungicide that cannot help.
              AgroSentinel reads the leaf, the wind and the soil together, and says <strong className="font-semibold text-[var(--ink)]">&ldquo;not sure&rdquo;</strong> when the evidence disagrees.
            </p>

            <div className="flex flex-wrap items-center gap-3">
              <Link href={primary.href} className="btn-primary w-full no-underline sm:w-auto" style={{ minHeight: 48, paddingInline: 22, fontSize: 15 }}>
                {primary.label} <ArrowRight size={18} aria-hidden />
              </Link>
              <Link href="/#how" className="btn-ghost w-full no-underline sm:w-auto" style={{ minHeight: 48, paddingInline: 22, fontSize: 15 }}>
                See how it works
              </Link>
            </div>

            <div className="flex flex-wrap gap-2" aria-label="The three causes it tells apart">
              <span className="cause cause-biotic">Crop disease</span>
              <span className="cause cause-chem">Chemical burn</span>
              <span className="cause cause-metal">Heavy metal</span>
            </div>
          </div>

          {/* Example case card */}
          <figure className="relative m-0 overflow-hidden rounded-[14px] border border-[var(--line-strong)] bg-white shadow-[var(--shadow-2)]">
            <div className="relative aspect-[4/3] w-full bg-[var(--surface-2)]">
              <Image
                src="/demo_abiotic_leaf.jpg" alt="Rice leaf with a burnt, bleached tip, with factory chimneys behind the field"
                fill priority sizes="(min-width:1024px) 480px, 100vw" className="object-cover object-[50%_40%]"
              />
              <span className="mono absolute left-3 top-3 rounded bg-white/95 px-2 py-1 text-[11px] font-medium tracking-wide text-[var(--ink)]">
                DEMO SPECIMEN
              </span>
            </div>
            <figcaption className="grid gap-4 p-5">
              <p className="eyebrow">What the system weighs</p>
              <ul className="grid gap-3 text-[15px]">
                <li className="flex gap-3">
                  <Camera size={18} className="mt-0.5 shrink-0 text-[var(--ink-3)]" aria-hidden />
                  <span><b className="font-semibold">Leaf:</b> sharp bleached tip, no spores seen</span>
                </li>
                <li className="flex gap-3">
                  <Wind size={18} className="mt-0.5 shrink-0 text-[var(--ink-3)]" aria-hidden />
                  <span><b className="font-semibold">Wind:</b> blew from a nearby kiln toward the farm for much of the week</span>
                </li>
                <li className="flex gap-3">
                  <Droplets size={18} className="mt-0.5 shrink-0 text-[var(--ink-3)]" aria-hidden />
                  <span><b className="font-semibold">Soil:</b> no lab report yet</span>
                </li>
              </ul>
              <div className="rounded-[var(--radius)] border border-[#e6c79b] bg-[var(--chem-soft)] p-4">
                <p className="cause cause-chem" style={{ background: 'transparent', padding: 0 }}>Most likely: chemical injury</p>
                <p className="mt-2 text-[15px] leading-snug text-[#4a2a05]">
                  Do not spray fungicide. Look for the same burn on weeds on the factory side to confirm.
                </p>
              </div>
              <p className="text-xs text-[var(--ink-3)]">Illustrative example, not a real scan. Real results appear after you photograph a leaf.</p>
            </figcaption>
          </figure>
        </div>
      </section>

      {/* ═════════ HOW IT WORKS ═════════ */}
      <section id="how" className="scroll-mt-20 py-16 sm:py-20">
        <div className="container-x grid gap-12">
          <header className="grid max-w-2xl gap-3">
            <p className="eyebrow">How it works</p>
            <h2 className="font-[family-name:var(--font-display)] text-[clamp(1.7rem,3.6vw,2.4rem)] leading-tight">A photo alone cannot settle it, so we add the rest of the evidence</h2>
            <p className="text-[16px] leading-relaxed text-[var(--ink-2)]">
              Image-only tools often fail on field photos taken outside their training set. One widely cited study saw accuracy fall from
              99.35% to 31.4% (Mohanty et al., 2016). A plant pathologist asks about more than the leaf, and so does AgroSentinel.
            </p>
          </header>

          <ol className="grid gap-4 md:grid-cols-4">
            {STEPS.map((s, i) => (
              <li key={s.title} className="relative grid content-start gap-3 rounded-[var(--radius)] border border-[var(--line)] bg-white p-5">
                <div className="flex items-center justify-between">
                  <span className="grid h-11 w-11 place-items-center rounded-lg bg-[var(--brand-pale)] text-[var(--brand)]"><s.icon size={22} aria-hidden /></span>
                  <span className="mono text-[13px] font-medium text-[var(--ink-3)]">0{i + 1}</span>
                </div>
                <h3 className="text-[17px]">{s.title}</h3>
                <p className="text-[14.5px] leading-relaxed text-[var(--ink-2)]">{s.text}</p>
                {i < STEPS.length - 1 && (
                  <ArrowRight size={18} aria-hidden className="absolute -right-[13px] top-1/2 z-10 hidden -translate-y-1/2 rounded-full border border-[var(--line)] bg-white p-0.5 text-[var(--ink-3)] md:block" />
                )}
              </li>
            ))}
          </ol>

          {/* Six clues */}
          <div className="grid gap-5">
            <div className="grid gap-2">
              <h3 className="font-[family-name:var(--font-display)] text-xl">Six clues, and which cause each one points to</h3>
              <p className="text-[15px] text-[var(--ink-2)]">The system collects as many as it can for every scan. Missing clues are ignored, never counted against a cause.</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {CLUES.map((c) => (
                <article key={c.title} className="grid content-start gap-4 rounded-[var(--radius)] border border-[var(--line)] bg-white p-5">
                  <div className="flex items-start gap-3">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-[var(--surface-2)] text-[var(--ink)]"><c.icon size={20} aria-hidden /></span>
                    <div>
                      <h4 className="font-[family-name:var(--font-display)] text-[16px] font-bold leading-tight">{c.title}</h4>
                      <p className="mt-0.5 text-[14px] text-[var(--ink-3)]">{c.ask}</p>
                    </div>
                  </div>
                  <dl className="grid gap-2 text-[14px]">
                    {([['biotic', 'Disease', c.biotic], ['chem', 'Chemical', c.chem], ['metal', 'Metal', c.metal]] as const).map(([k, label, text]) => (
                      <div key={k} className="grid grid-cols-[5.2rem_1fr] items-baseline gap-2">
                        <dt className={`cause cause-${k} justify-self-start`} style={{ padding: '2px 8px', fontSize: 11 }}>{label}</dt>
                        <dd className="m-0 text-[var(--ink-2)]">{text}</dd>
                      </div>
                    ))}
                  </dl>
                </article>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ═════════ FEATURES ═════════ */}
      <section id="features" className="scroll-mt-20 border-y border-[var(--line)] bg-white py-16 sm:py-20">
        <div className="container-x grid gap-10">
          <header className="grid max-w-2xl gap-3">
            <p className="eyebrow">What you can do</p>
            <h2 className="font-[family-name:var(--font-display)] text-[clamp(1.7rem,3.6vw,2.4rem)] leading-tight">Six tools in one dashboard</h2>
          </header>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f) => (
              <Link key={f.tab} href={`/dashboard?tab=${f.tab}`}
                className="group grid content-start gap-3 rounded-[var(--radius)] border border-[var(--line)] bg-[var(--paper)] p-5 no-underline transition hover:border-[var(--brand)] hover:bg-white hover:shadow-[var(--shadow-1)]">
                <span className="grid h-11 w-11 place-items-center rounded-lg bg-white text-[var(--brand)] ring-1 ring-[var(--line)] transition group-hover:bg-[var(--brand)] group-hover:text-white">
                  <f.icon size={22} aria-hidden />
                </span>
                <h3 className="text-[17px] text-[var(--ink)]">{f.title}</h3>
                <p className="text-[14.5px] leading-relaxed text-[var(--ink-2)]">{f.text}</p>
                <span className="mt-1 inline-flex items-center gap-1 text-sm font-semibold text-[var(--brand)]">Open <ArrowRight size={16} aria-hidden className="transition group-hover:translate-x-0.5" /></span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* ═════════ STATUS ═════════ */}
      <section id="status" className="scroll-mt-20 py-16 sm:py-20">
        <div className="container-x grid gap-10">
          <header className="grid max-w-2xl gap-3">
            <p className="eyebrow">Project status</p>
            <h2 className="font-[family-name:var(--font-display)] text-[clamp(1.7rem,3.6vw,2.4rem)] leading-tight">What is built, and what is still to prove</h2>
            <p className="text-[16px] leading-relaxed text-[var(--ink-2)]">
              We have not yet measured field accuracy. The pilot is collecting cases labelled blind by agronomists and confirmed by lab tests.
              Until then this site shows no accuracy figure.
            </p>
          </header>
          <div className="grid gap-4 md:grid-cols-3">
            <StatusCol tone="safe" title="Built and tested in code" items={[
              'Wind-driven exposure model using only the past 7 days',
              'Photo checked against a strict format, with a safe fallback',
              'Three-cause evidence fusion that can say "not sure"',
              'Safety rules that block spray advice near pollution',
              'Reproducible evaluation tooling',
            ]} />
            <StatusCol tone="warn" title="Being validated" items={[
              'Accuracy on real field cases',
              'Agreement between two blind agronomists',
              'Heavy-metal results confirmed by a lab',
              'Calibrating how much each clue should count',
            ]} />
            <StatusCol tone="plan" title="Planned research" items={[
              'Does wind direction line up with where damage appears?',
              'Re-scans after 3 and 7 days to see if damage spreads',
              'Satellite cross-checks (Sentinel-2, Sentinel-5P)',
              'An open dataset and a farmer decision study',
            ]} />
          </div>
        </div>
      </section>

      {/* ═════════ CTA ═════════ */}
      <section className="bg-[var(--brand)] py-14 text-white sm:py-16">
        <div className="container-x flex flex-col items-start justify-between gap-6 md:flex-row md:items-center">
          <div className="grid max-w-xl gap-2">
            <h2 className="font-[family-name:var(--font-display)] text-[clamp(1.5rem,3.2vw,2.1rem)] !text-white">Try a scan on a registered plot</h2>
            <p className="text-[15px] text-white/80">Register a plot, answer the weekly survey, then photograph a leaf.</p>
          </div>
          <Link href={primary.href} className="inline-flex min-h-[48px] items-center gap-2 rounded-md bg-white px-6 text-[15px] font-semibold text-[var(--brand)] no-underline hover:bg-[var(--brand-pale)]">
            {primary.label} <ArrowRight size={18} aria-hidden />
          </Link>
        </div>
      </section>
    </div>
  )
}

function StatusCol({ tone, title, items }: { tone: 'safe' | 'warn' | 'plan'; title: string; items: string[] }) {
  const style = {
    safe: { bg: 'var(--safe-soft)', fg: 'var(--safe)' },
    warn: { bg: 'var(--warn-soft)', fg: 'var(--warn)' },
    plan: { bg: 'var(--metal-soft)', fg: 'var(--metal)' },
  }[tone]
  return (
    <div className="grid content-start gap-4 rounded-[var(--radius)] border border-[var(--line)] bg-white p-5">
      <span className="mono w-fit rounded px-2 py-1 text-[11px] font-medium uppercase tracking-wider" style={{ background: style.bg, color: style.fg }}>{title}</span>
      <ul className="grid gap-2.5 text-[14.5px] text-[var(--ink-2)]">
        {items.map((t) => (
          <li key={t} className="flex gap-2.5"><Check size={16} className="mt-1 shrink-0" style={{ color: style.fg }} aria-hidden />{t}</li>
        ))}
      </ul>
    </div>
  )
}
