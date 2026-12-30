import { useNavigate } from 'react-router-dom'
import { averageWeight } from '../../lib/nutrition/weight'
import type { Weight } from '../../types/firestore'
import { Icon } from '../ui/Icon'

export function WeightRow({ weights }: { weights: Weight[] | null }) {
  const navigate = useNavigate()
  const last = weights?.at(-1)
  const average = last ? averageWeight(weights!, last.date) : null
  return (
    <button
      onClick={() => navigate('/weight')}
      className="card row spread"
      style={{ width: '100%', padding: '14px 18px', cursor: 'pointer', font: 'inherit', color: 'var(--ink-2)', fontWeight: 600 }}
    >
      Body weight
      <span className="row gap-8">
        <span className="muted tnum" style={{ fontSize: 12.5 }}>
          {average !== null ? `${average.toFixed(1)} kg average` : weights ? 'Add your first' : ''}
        </span>
        <Icon name="forward" size={16} color="var(--ink-3)" />
      </span>
    </button>
  )
}
