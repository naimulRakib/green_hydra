// Heavy metal pipeline as one inline SVG. Server component, no JavaScript.
// Geometry is computed from HEAVY_METAL_GROUPS so adding an input redraws the figure.
import { HEAVY_METAL_GROUPS, SEVERITY_BANDS, WRITE_BACK_MIN } from '@/lib/research/pipeline'

const W = 960
const BOX_X = 16, BOX_W = 330
const ROW_H = 20, HEAD_H = 26, GAP = 14
const SUM_X = 470, SUM_W = 150
const OUT_X = 700, OUT_W = 244
const BAND_COLOR: Record<string, string> = { low: '#4a7c59', moderate: '#d9892b', high: '#b4472f', critical: '#7d1d17' }
const INK = '#17231b', INK3 = '#5d6c61', LINE = '#bfc6b9', METAL = '#5a4f8f'

export default function PipelineDiagram() {
  const boxes: Array<{ g: (typeof HEAVY_METAL_GROUPS)[number]; y: number; h: number }> = []
  for (const g of HEAVY_METAL_GROUPS) {
    const prev = boxes[boxes.length - 1]
    boxes.push({ g, y: prev ? prev.y + prev.h + GAP : 16, h: HEAD_H + g.items.length * ROW_H + 8 })
  }
  const last = boxes[boxes.length - 1]
  const H = Math.max(last.y + last.h + GAP, 400)
  const sumY = H / 2 - 50
  const sumH = 100

  return (
    <figure className="m-0">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-labelledby="pipe-title pipe-desc">
        <title id="pipe-title">Heavy metal risk score pipeline</title>
        <desc id="pipe-desc">
          Four groups of inputs add weights to one score. The sum is capped at 1.00 and mapped to a severity band.
          Scores of {WRITE_BACK_MIN} or more are saved as unverified model reports, which are never read back as evidence.
        </desc>
        <defs>
          <marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0 0L10 5L0 10z" fill={INK3} />
          </marker>
        </defs>

        {boxes.map(({ g, y: by, h }) => (
          <g key={g.id}>
            <rect x={BOX_X} y={by} width={BOX_W} height={h} rx={8} fill="#fff" stroke={LINE} />
            <text x={BOX_X + 12} y={by + 18} fontSize={13} fontWeight={600} fill={INK}>
              {g.title}{g.exclusive ? ' (one of)' : ''}
            </text>
            {g.items.map((i, k) => (
              <g key={i.id}>
                <text x={BOX_X + 14} y={by + HEAD_H + 14 + k * ROW_H} fontSize={12} fill={INK3}>{i.label}</text>
                <text x={BOX_X + BOX_W - 12} y={by + HEAD_H + 14 + k * ROW_H} fontSize={12} fill={METAL} textAnchor="end" fontFamily="ui-monospace, monospace" fontWeight={600}>+{i.weight.toFixed(2)}</text>
              </g>
            ))}
            <path
              d={`M${BOX_X + BOX_W} ${by + h / 2} C ${BOX_X + BOX_W + 70} ${by + h / 2}, ${SUM_X - 70} ${sumY + sumH / 2}, ${SUM_X} ${sumY + sumH / 2}`}
              fill="none" stroke={LINE} strokeWidth={1.5} markerEnd="url(#arr)"
            />
          </g>
        ))}

        <rect x={SUM_X} y={sumY} width={SUM_W} height={sumH} rx={10} fill={METAL} />
        <text x={SUM_X + SUM_W / 2} y={sumY + 34} fontSize={22} fill="#fff" textAnchor="middle" fontWeight={600}>Σ weights</text>
        <text x={SUM_X + SUM_W / 2} y={sumY + 58} fontSize={12} fill="#fff" textAnchor="middle">capped at 1.00</text>
        <text x={SUM_X + SUM_W / 2} y={sumY + 78} fontSize={12} fill="#fff" textAnchor="middle">score = min(1, Σ)</text>

        <path d={`M${SUM_X + SUM_W} ${sumY + 30} L ${OUT_X - 6} ${70}`} fill="none" stroke={INK3} strokeWidth={1.5} markerEnd="url(#arr)" />
        <path d={`M${SUM_X + SUM_W} ${sumY + 70} L ${OUT_X - 6} ${H - 120}`} fill="none" stroke={INK3} strokeWidth={1.5} markerEnd="url(#arr)" />

        {/* Severity bands */}
        <text x={OUT_X} y={30} fontSize={13} fontWeight={600} fill={INK}>Severity band</text>
        {SEVERITY_BANDS.map((b, i) => {
          const from = b.from, to = SEVERITY_BANDS[i + 1]?.from ?? 1
          const x = OUT_X + from * OUT_W, w = (to - from) * OUT_W
          return (
            <g key={b.id}>
              <rect x={x} y={44} width={w} height={26} fill={BAND_COLOR[b.id]} />
              <text x={x + w / 2} y={61} fontSize={9.5} fill="#fff" textAnchor="middle" fontWeight={600}>{b.label}</text>
              <text x={x} y={86} fontSize={10.5} fill={INK3}>{from.toFixed(2)}</text>
            </g>
          )
        })}
        <text x={OUT_X + OUT_W} y={86} fontSize={10.5} fill={INK3} textAnchor="end">1.00</text>
        <text x={OUT_X} y={110} fontSize={12} fill={INK3}>Shown to the farmer with the</text>
        <text x={OUT_X} y={126} fontSize={12} fill={INK3}>metals that triggered it.</text>

        {/* Write back */}
        <rect x={OUT_X} y={H - 150} width={OUT_W} height={130} rx={8} fill="#fff" stroke={LINE} />
        <text x={OUT_X + 12} y={H - 128} fontSize={13} fontWeight={600} fill={INK}>Saved as a model report when</text>
        <text x={OUT_X + 12} y={H - 108} fontSize={12} fill={INK3}>score ≥ {WRITE_BACK_MIN.toFixed(2)}, or verdict is pollution,</text>
        <text x={OUT_X + 12} y={H - 92} fontSize={12} fill={INK3}>or zone arsenic is High.</text>
        <text x={OUT_X + 12} y={H - 68} fontSize={12} fill={INK3}>Stored with verified = false and</text>
        <text x={OUT_X + 12} y={H - 52} fontSize={12} fill={INK3}>never read back as evidence, so</text>
        <text x={OUT_X + 12} y={H - 36} fontSize={12} fill={INK3}>the score cannot feed itself.</text>
      </svg>
    </figure>
  )
}
