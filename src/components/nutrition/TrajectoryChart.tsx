import { useState } from 'react'
import { parseKey } from '../../lib/dateKey'
import type { Trajectory } from '../../lib/nutrition/forecast'
import { axisTicks } from '../../lib/training/stats'
import type { DateKey } from '../../types/firestore'

const W = 340
const H = 190
const LEFT = 30
const RIGHT = W - 10
const TOP = 16
const BOTTOM = H - 22
const dayMonth = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' })
const show = (key: DateKey) => dayMonth.format(parseKey(key))
const PLAN = { stroke: 'var(--ink-2)', strokeWidth: 2, strokeDasharray: '2 5', strokeLinecap: 'round' } as const
const YOURS = { stroke: 'var(--accent)', strokeWidth: 2.5, strokeLinecap: 'round' } as const

// Where weight is heading: the plan, what's really been eaten, and the
// weigh-ins. The key doubles as the readout; touch or drag for another date.
export function TrajectoryChart({ points, weighIns, today }: Pick<Trajectory, 'points' | 'weighIns'> & { today: DateKey }) {
  const [picked, setPicked] = useState<number | null>(null)
  const last = points.length - 1
  const at = picked ?? last
  const current = points[at]

  const ticks = axisTicks([
    ...points.flatMap((p) => (p.yours === null ? [p.plan] : [p.plan, p.yours])),
    ...weighIns.map((w) => w.kg),
  ])
  const [low, high] = [ticks[0], ticks[ticks.length - 1]]
  const x = (i: number) => LEFT + (i / last) * (RIGHT - LEFT)
  const y = (kg: number) => BOTTOM - ((kg - low) / (high - low)) * (BOTTOM - TOP)
  const path = (pick: (p: Trajectory['points'][number]) => number) => points.map((p, i) => `${x(i)},${y(pick(p))}`).join(' ')
  const now = points.findIndex((p) => p.date === today)
  const weighIn = weighIns.find((w) => w.date === current.date)
  const hasYours = current.yours !== null

  const pick = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    const share = (((e.clientX - box.left) / box.width) * W - LEFT) / (RIGHT - LEFT)
    setPicked(Math.max(0, Math.min(last, Math.round(share * last))))
  }

  const plan = current.plan.toFixed(1)
  const yours = current.yours?.toFixed(1)
  return (
    <div>
      <div className="muted" style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>
        {picked === null ? `By ${show(current.date)}` : show(current.date)}
      </div>
      {hasYours && <Key line={YOURS} label="On what you've eaten" value={`${yours} kg`} />}
      <Key line={PLAN} label="On your plan" value={`${plan} kg`} />
      <div className="row spread" style={{ fontSize: 13, fontWeight: 600, minHeight: 24 }}>
        <span className="row gap-8">
          <svg width={26} height={10} aria-hidden><circle cx={13} cy={5} r={4} fill="var(--ink)" /></svg>
          Weigh-ins
        </span>
        {weighIn && <span className="tnum">{weighIn.kg} kg</span>}
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="slider"
        tabIndex={0}
        aria-label="Weight forecast by date"
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={at}
        aria-valuetext={`${show(current.date)}: ${hasYours ? `${yours} kg on what you've eaten, ` : ''}${plan} kg on your plan`}
        style={{ display: 'block', width: '100%', marginTop: 6, touchAction: 'pan-y' }}
        onPointerDown={pick}
        onPointerMove={pick}
        onPointerLeave={() => setPicked(null)}
        onBlur={() => setPicked(null)}
        onKeyDown={(e) => {
          const step = { ArrowLeft: -7, ArrowRight: 7 }[e.key]
          if (step) setPicked(Math.max(0, Math.min(last, at + step)))
        }}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={LEFT} x2={RIGHT} y1={y(t)} y2={y(t)} stroke="var(--hairline)" />
            <text x={LEFT - 6} y={y(t) + 4} textAnchor="end" fontSize={11} fill="var(--ink-2)" className="tnum">{t}</text>
          </g>
        ))}
        <line x1={x(now)} x2={x(now)} y1={TOP} y2={BOTTOM} stroke="var(--ink-4)" />
        <text x={x(now)} y={TOP - 5} fontSize={11} fill="var(--ink-2)" textAnchor={now < last * 0.1 ? 'start' : 'middle'}>Today</text>
        {now > last * 0.15 && <text x={LEFT} y={H - 6} fontSize={11} fill="var(--ink-2)">{show(points[0].date)}</text>}
        <text x={RIGHT} y={H - 6} fontSize={11} fill="var(--ink-2)" textAnchor="end">{show(points[last].date)}</text>
        <polyline points={path((p) => p.plan)} fill="none" {...PLAN} />
        {points[0].yours !== null && <polyline points={path((p) => p.yours!)} fill="none" strokeLinejoin="round" {...YOURS} />}
        {weighIns.map((w) => (
          <circle key={w.date} cx={x(points.findIndex((p) => p.date === w.date))} cy={y(w.kg)} r={4} fill="var(--ink)" stroke="var(--surface)" strokeWidth={2} />
        ))}
        {picked !== null && <line x1={x(at)} x2={x(at)} y1={TOP} y2={BOTTOM} stroke="var(--ink-3)" />}
        <circle cx={x(at)} cy={y(current.plan)} r={4} fill="var(--ink-2)" stroke="var(--surface)" strokeWidth={2} />
        {current.yours !== null && <circle cx={x(at)} cy={y(current.yours)} r={5} fill="var(--accent)" stroke="var(--surface)" strokeWidth={2} />}
      </svg>
    </div>
  )
}

function Key({ line, label, value }: { line: React.SVGProps<SVGLineElement>; label: string; value: string }) {
  return (
    <div className="row spread" style={{ fontSize: 13, fontWeight: 600, minHeight: 24 }}>
      <span className="row gap-8">
        <svg width={26} height={10} aria-hidden><line x1={2} x2={24} y1={5} y2={5} {...line} /></svg>
        {label}
      </span>
      <span className="tnum" style={{ fontSize: 17, fontWeight: 800 }}>{value}</span>
    </div>
  )
}
