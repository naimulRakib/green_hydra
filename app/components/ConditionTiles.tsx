import { Thermometer, Droplets, Wind, Factory } from 'lucide-react'

/**
 * Current-conditions panel for the dashboard overview.
 * Each reading is drawn against the range that matters, so a farmer can see
 * at a glance whether conditions favour fungal disease or carry factory air:
 *   temperature 17–28 °C and humidity ≥ 85 % are the rice-blast-favourable
 *   ranges already used by the dashboard's blast-risk alert.
 */

const CARDINALS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW']
const cardinal = (deg: number) => CARDINALS[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16]

interface Props {
  temperature: number
  humidity: number
  precipitationMm: number
  windSpeedKmh: number
  /** Direction the wind blows FROM, degrees (meteorological). */
  windFromDeg: number
  maxTemperature?: number | null
  plumesActive: number
  sourcesMonitored: number
}

export default function ConditionTiles(p: Props) {
  const tempFavours = p.temperature >= 17 && p.temperature <= 28
  const humFavours = p.humidity >= 85
  const blastWatch = tempFavours && humFavours

  return (
    <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(220px,1fr))]">
      {/* Temperature */}
      <Tile icon={<Thermometer size={16} aria-hidden />} label="Temperature">
        <Big value={`${p.temperature}`} unit="°C" />
        <Range value={p.temperature} min={5} max={45} zoneFrom={17} zoneTo={28} label="Rice-blast range 17 to 28 °C" />
        <Sub>{p.maxTemperature != null ? `Today's high ${p.maxTemperature} °C` : ' '}</Sub>
      </Tile>

      {/* Humidity */}
      <Tile icon={<Droplets size={16} aria-hidden />} label="Humidity">
        <Big value={`${p.humidity}`} unit="%" />
        <Range value={p.humidity} min={0} max={100} zoneFrom={85} zoneTo={100} label="Fungus-favouring above 85 %" />
        <Sub>Rain {p.precipitationMm} mm{blastWatch ? ' · blast watch' : ''}</Sub>
      </Tile>

      {/* Wind */}
      <Tile icon={<Wind size={16} aria-hidden />} label="Wind">
        <div className="flex items-center gap-4">
          <Compass fromDeg={p.windFromDeg} />
          <div>
            <Big value={`${p.windSpeedKmh}`} unit="km/h" />
            <Sub>From {cardinal(p.windFromDeg)} ({p.windFromDeg}°)</Sub>
          </div>
        </div>
        <p className="text-[12px] leading-snug text-[var(--ink-3)]">Arrow shows where the air is heading.</p>
      </Tile>

      {/* Plumes */}
      <Tile icon={<Factory size={16} aria-hidden />} label="Factory plumes">
        {p.plumesActive === 0 ? (
          <Big value="Clear" tone="safe" />
        ) : (
          <Big value={`${p.plumesActive} in path`} tone="danger" />
        )}
        <div className="flex items-center gap-2" aria-hidden>
          {Array.from({ length: Math.min(p.sourcesMonitored, 12) }).map((_, i) => (
            <span key={i} className="h-2.5 w-2.5 rounded-full"
              style={{ background: i < p.plumesActive ? 'var(--danger)' : 'var(--line-strong)' }} />
          ))}
        </div>
        <Sub>
          {p.plumesActive === 0
            ? `${p.sourcesMonitored} sources monitored, none upwind`
            : `${p.plumesActive} of ${p.sourcesMonitored} sources upwind of your farm`}
        </Sub>
      </Tile>
    </div>
  )
}

function Tile({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <section className="grid content-start gap-3 rounded-[var(--radius)] border border-[var(--line)] bg-white p-4" aria-label={label}>
      <h3 className="flex items-center gap-2 font-[family-name:var(--nf-body)] text-[13px] font-semibold text-[var(--ink-3)]">
        <span className="grid h-7 w-7 place-items-center rounded-md bg-[var(--surface-2)] text-[var(--ink-2)]">{icon}</span>
        {label}
      </h3>
      {children}
    </section>
  )
}

function Big({ value, unit, tone }: { value: string; unit?: string; tone?: 'safe' | 'danger' }) {
  const color = tone === 'safe' ? 'var(--safe)' : tone === 'danger' ? 'var(--danger)' : 'var(--ink)'
  return (
    <p className="m-0 font-[family-name:var(--font-display)] text-[2rem] font-bold leading-none tabular-nums" style={{ color }}>
      {value}{unit && <span className="ml-1 text-[0.95rem] font-medium text-[var(--ink-3)]">{unit}</span>}
    </p>
  )
}

function Sub({ children }: { children: React.ReactNode }) {
  return <p className="m-0 text-[13px] text-[var(--ink-2)]">{children}</p>
}

/** Horizontal scale with the disease-favouring zone shaded and a marker for the reading. */
function Range({ value, min, max, zoneFrom, zoneTo, label }: {
  value: number; min: number; max: number; zoneFrom: number; zoneTo: number; label: string
}) {
  const pct = (v: number) => Math.max(0, Math.min(100, ((v - min) / (max - min)) * 100))
  const inZone = value >= zoneFrom && value <= zoneTo
  return (
    <div role="img" aria-label={`${label}. Current reading ${value}${inZone ? ', inside this range' : ', outside this range'}`}>
      <div className="relative h-2.5 rounded-full bg-[var(--surface-2)]">
        <div className="absolute inset-y-0 rounded-full bg-[var(--warn-soft)] ring-1 ring-inset ring-[#e6c79b]"
          style={{ left: `${pct(zoneFrom)}%`, width: `${pct(zoneTo) - pct(zoneFrom)}%` }} />
        <div className="absolute top-1/2 h-4 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-sm"
          style={{ left: `${pct(value)}%`, background: inZone ? 'var(--warn)' : 'var(--ink)' }} />
      </div>
      <p className="mt-1.5 flex items-center gap-1.5 text-[12px] text-[var(--ink-3)]">
        <span className="inline-block h-2 w-3 rounded-sm bg-[var(--warn-soft)] ring-1 ring-inset ring-[#e6c79b]" aria-hidden />
        {label}
      </p>
    </div>
  )
}

/** Compass: arrow points to where the wind is going (opposite of the "from" direction). */
function Compass({ fromDeg }: { fromDeg: number }) {
  const heading = (fromDeg + 180) % 360
  return (
    <svg width="76" height="76" viewBox="0 0 76 76" role="img" aria-label={`Wind blowing toward ${cardinal(heading)}`} className="shrink-0">
      <circle cx="38" cy="38" r="35" fill="var(--surface-2)" stroke="var(--line-strong)" />
      {[0, 90, 180, 270].map((a) => (
        <line key={a} x1="38" y1="5" x2="38" y2="10" stroke="var(--ink-3)" strokeWidth="1.5" transform={`rotate(${a} 38 38)`} />
      ))}
      <text x="38" y="19" textAnchor="middle" fontSize="9" fontWeight="600" fill="var(--ink-2)" fontFamily="var(--nf-mono), monospace">N</text>
      <g transform={`rotate(${heading} 38 38)`}>
        <path d="M38 14 L45 38 L38 33 L31 38 Z" fill="var(--brand)" />
        <path d="M38 62 L38 33" stroke="var(--brand)" strokeWidth="2" strokeLinecap="round" />
      </g>
      <circle cx="38" cy="38" r="2.5" fill="#fff" stroke="var(--brand)" />
    </svg>
  )
}
