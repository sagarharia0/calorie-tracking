import { useState } from 'react'
import { useNow } from '../../hooks/useNow'
import { restBreathAt } from '../../lib/training/pacer'
import { BreathShape } from './BreathShape'

// Slow breathing to follow while resting: in for 4 seconds, out for 6.
export function RestBreathing() {
  const [startedAt] = useState(() => Date.now())
  const { word, fill } = restBreathAt(useNow() - startedAt)
  return (
    <div className="row center gap-20" style={{ paddingBottom: 12 }}>
      <BreathShape fill={fill} color={word === 'In' ? 'var(--carbs)' : 'var(--protein)'} size="96px" />
      <div style={{ fontSize: 56, fontWeight: 800, lineHeight: 1, width: 110 }}>{word}</div>
    </div>
  )
}
