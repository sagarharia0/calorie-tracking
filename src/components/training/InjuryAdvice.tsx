import { todayKey } from '../../lib/dateKey'
import { adviceFor } from '../../lib/training/injuries'
import type { DateKey, InjuryArea } from '../../types/firestore'

// When to stop and get help. Nothing if there's no reason to.
export function InjuryAdvice({ injury }: { injury: InjuryArea & { startedOn: DateKey } }) {
  const advice = adviceFor(injury, todayKey())
  if (advice.length === 0) return null
  return (
    <div role="note" className="chip-fat col gap-8" style={{ padding: 12, borderRadius: 14, fontSize: 13, fontWeight: 600, lineHeight: 1.45 }}>
      {advice.map((a) => <div key={a}>{a}</div>)}
    </div>
  )
}
