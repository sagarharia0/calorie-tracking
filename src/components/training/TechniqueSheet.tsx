import { useRef } from 'react'
import type { Exercise } from '../../lib/training/plan'
import type { Overlay, Technique } from '../../lib/training/technique'

type Picture = NonNullable<Technique['picture']>
type FrameName = Overlay['frame']

// Only the addresses are bundled. A picture is fetched when it's first shown,
// or read from the offline cache, which fills after the app has loaded.
const URLS = import.meta.glob<string>('../../assets/technique/*.webp', { eager: true, query: '?url', import: 'default' })
const urlFor = (id: string, frame: FrameName) => URLS[`../../assets/technique/${id}-${frame}.webp`]

export function TechniqueSheet({ exercise, technique, onClose }: {
  exercise: Exercise
  technique: Technique
  onClose: () => void
}) {
  const { picture, cues, mistakes, source } = technique

  // Closing goes through the browser history, which takes a moment. A second
  // tap before then would go back again and leave the workout.
  const leaving = useRef(false)
  const close = () => {
    if (leaving.current) return
    leaving.current = true
    onClose()
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`How to do ${exercise.name}`}
      className="col"
      style={{ position: 'fixed', inset: 0, zIndex: 20, background: 'var(--bg)' }}
    >
      <div className="scroll" style={{ flex: 1, minHeight: 0, padding: '16px 18px' }}>
        <div style={{ fontSize: 20, fontWeight: 800, marginBottom: 12 }}>{exercise.name}</div>
        {picture ? (
          <div className="tech-frames" role="img" aria-label={`${exercise.name}: start and halfway positions`}>
            <Frame id={exercise.id} frame="start" picture={picture} />
            <Frame id={exercise.id} frame="end" picture={picture} />
          </div>
        ) : (
          <div className="card muted" style={{ fontSize: 13, fontWeight: 600, lineHeight: 1.45 }}>
            No picture yet. The ones we found weren't accurate enough to copy.
          </div>
        )}

        <dl className="col gap-10" style={{ margin: '16px 0' }}>
          {cues.map((c) => (
            <div key={c.part} className="row gap-10" style={{ alignItems: 'baseline' }}>
              <dt className="muted" style={{ width: 52, flexShrink: 0, fontSize: 12.5, fontWeight: 700 }}>{c.part}</dt>
              <dd style={{ margin: 0, fontSize: 16, fontWeight: 700, lineHeight: 1.35 }}>{c.text}</dd>
            </div>
          ))}
        </dl>

        <div className="card chip-fat" style={{ padding: 14 }}>
          <div style={{ fontSize: 13, fontWeight: 800 }}>Avoid</div>
          <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 14, fontWeight: 600, lineHeight: 1.5 }}>
            {mistakes.map((m) => <li key={m}>{m}</li>)}
          </ul>
        </div>

        <div className="muted" style={{ marginTop: 12, fontSize: 12, lineHeight: 1.45 }}>
          Based on{' '}
          <a href={source.url} target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>{source.name}'s guide</a>.
          {picture && ' The picture is AI-generated.'}
        </div>
      </div>
      <div style={{ padding: '10px 18px max(16px, env(safe-area-inset-bottom))' }}>
        <button className="btn" autoFocus onClick={close} style={{ height: 56, cursor: 'pointer' }}>Close</button>
      </div>
    </div>
  )
}

function Frame({ id, frame, picture }: { id: string; frame: FrameName; picture: Picture }) {
  const { width, height, overlay } = picture
  return (
    <div className={`tech-frame ${frame}`}>
      <svg viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
        <image href={urlFor(id, frame)} width={width} height={height} />
        {overlay?.frame === frame && <Marks overlay={overlay} />}
      </svg>
      <span className="pill">{frame === 'start' ? 'Start' : 'Halfway'}</span>
    </div>
  )
}

function Marks({ overlay: { arrows = [], lines = [], dots = [], label } }: { overlay: Overlay }) {
  return (
    <g className="tech-marks">
      {lines.map(([x1, y1, x2, y2]) => <path key={`${x1},${y1}`} d={`M${x1} ${y1}L${x2} ${y2}`} />)}
      {arrows.map(([x1, y1, x2, y2]) => (
        <g key={`${x1},${y1}`}>
          <path d={`M${x1} ${y1}L${x2} ${y2}`} />
          <path
            d="M-16 -13L0 0L-16 13"
            transform={`translate(${x2} ${y2}) rotate(${(Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI})`}
          />
        </g>
      ))}
      {dots.map(([x, y]) => <circle key={`${x},${y}`} cx={x} cy={y} r={17} />)}
      <text x={label.x} y={label.y}>{label.text}</text>
    </g>
  )
}
