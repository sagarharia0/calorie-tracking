import { useState } from 'react'
import { formatYearDate, parseKey } from '../../lib/dateKey'
import { axisTicks, type Metric } from '../../lib/training/stats'

const W = 340
const H = 150
const LEFT = 42
const RIGHT = W - 12
const TOP = 12
const BOTTOM = H - 24

const show = (n: number) => n.toLocaleString('en-GB')

// One line over time. Touch or drag anywhere to read a session's value.
export function ProgressChart({ title, note, unit, points }: Metric) {
  const [picked, setPicked] = useState<number | null>(null)
  const last = points.length - 1
  const at = Math.min(picked ?? last, last)
  const current = points[at]
  if (!current) return null

  const ticks = axisTicks(points.map((p) => p.value))
  const [low, high] = [ticks[0], ticks[ticks.length - 1]]
  const times = points.map((p) => parseKey(p.date).getTime())
  const span = times[last] - times[0]
  // Sessions all on one day are spread evenly instead.
  const xs = times.map((t, i) =>
    LEFT + 6 + (span > 0 ? (t - times[0]) / span : i / Math.max(1, last)) * (RIGHT - LEFT - 6))
  const y = (v: number) => BOTTOM - ((v - low) / (high - low)) * (BOTTOM - TOP)
  const change = Math.round((points[last].value - points[0].value) * 10) / 10

  const pick = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    const x = ((e.clientX - box.left) / box.width) * W
    setPicked(xs.reduce((best, v, i) => (Math.abs(v - x) < Math.abs(xs[best] - x) ? i : best), 0))
  }

  return (
    <section className="card" aria-label={title} style={{ padding: 14 }}>
      <div style={{ fontSize: 14, fontWeight: 700 }}>{title}</div>
      <div className="row spread aib gap-8" style={{ marginTop: 4 }}>
        <div style={{ fontSize: 24, fontWeight: 800, whiteSpace: 'nowrap' }}>
          {show(current.value)} <span className="muted" style={{ fontSize: 13, fontWeight: 600 }}>{unit}</span>
        </div>
        <div className="muted" style={{ fontSize: 12.5, fontWeight: 600, textAlign: 'right' }}>
          {picked === null && last > 0
            ? change === 0 ? 'Same as when you started' : `${change > 0 ? 'Up' : 'Down'} ${show(Math.abs(change))} ${unit} since you started`
            : formatYearDate(current.date)}
        </div>
      </div>
      {last > 0 && (
        <svg
          viewBox={`0 0 ${W} ${H}`}
          role="slider"
          tabIndex={0}
          aria-label={`${title} by session`}
          aria-valuemin={1}
          aria-valuemax={points.length}
          aria-valuenow={at + 1}
          aria-valuetext={`${show(current.value)} ${unit}, ${formatYearDate(current.date)}`}
          style={{ display: 'block', width: '100%', marginTop: 8, touchAction: 'pan-y' }}
          onPointerDown={pick}
          onPointerMove={pick}
          onPointerLeave={() => setPicked(null)}
          onBlur={() => setPicked(null)}
          onKeyDown={(e) => {
            const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
            if (step) setPicked(Math.max(0, Math.min(last, at + step)))
          }}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line x1={LEFT} x2={RIGHT} y1={y(t)} y2={y(t)} stroke="var(--hairline)" />
              <text x={LEFT - 6} y={y(t) + 4} textAnchor="end" fontSize={11} fill="var(--ink-2)" className="tnum">{show(t)}</text>
            </g>
          ))}
          <text x={LEFT} y={H - 6} fontSize={11} fill="var(--ink-2)">{formatYearDate(points[0].date)}</text>
          <text x={RIGHT} y={H - 6} fontSize={11} fill="var(--ink-2)" textAnchor="end">{formatYearDate(points[last].date)}</text>
          {picked !== null && <line x1={xs[at]} x2={xs[at]} y1={TOP} y2={BOTTOM} stroke="var(--ink-4)" />}
          <polyline
            points={points.map((p, i) => `${xs[i]},${y(p.value)}`).join(' ')}
            fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"
          />
          <circle cx={xs[at]} cy={y(current.value)} r={5} fill="var(--accent)" stroke="var(--surface)" strokeWidth={2} />
        </svg>
      )}
      {note && <div className="muted" style={{ marginTop: 6, fontSize: 12, fontWeight: 500, lineHeight: 1.4 }}>{note}</div>}
    </section>
  )
}
