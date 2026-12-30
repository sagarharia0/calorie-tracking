import type { Score } from '../../lib/training/score'

// Each part of the score, with the reason it got what it did.
export function ScoreBreakdown({ score }: { score: Score }) {
  return (
    <div className="col gap-12">
      {score.parts.map((p) => (
        <div key={p.key}>
          <div className="row spread" style={{ fontSize: 13, fontWeight: 700, marginBottom: 5 }}>
            <span>{p.label}</span>
            <span className="tnum">{p.points} <span className="muted" style={{ fontWeight: 600 }}>of {p.max}</span></span>
          </div>
          <div className="bar" style={{ color: 'var(--accent)' }}>
            <i style={{ width: `${(100 * p.points) / p.max}%` }} />
          </div>
          <div className="muted" style={{ fontSize: 12.5, fontWeight: 600, marginTop: 5 }}>{p.why}</div>
        </div>
      ))}
      {score.notes.map((n) => (
        <div key={n} className="muted" style={{ fontSize: 12.5, fontWeight: 600 }}>{n}</div>
      ))}
    </div>
  )
}
