import { useRef } from 'react'
import { exerciseName } from '../../lib/training/stats'
import type { Workout } from '../../types/firestore'
import { ExerciseProgress } from './ExerciseProgress'

// Progress charts over the workout in progress.
export function ProgressSheet({ exerciseId, workouts, onClose }: {
  exerciseId: string
  workouts: Workout[]
  onClose: () => void
}) {
  // A second tap before the browser has gone back would leave the workout.
  const leaving = useRef(false)
  const close = () => {
    if (leaving.current) return
    leaving.current = true
    onClose()
  }
  const name = exerciseName(exerciseId, workouts)
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${name} progress`}
      className="col"
      style={{ position: 'fixed', inset: 0, zIndex: 20, background: 'var(--bg)' }}
    >
      <div className="scroll" style={{ flex: 1, minHeight: 0, padding: '16px 18px' }}>
        <div style={{ fontSize: 20, fontWeight: 800, marginBottom: 12 }}>{name}</div>
        <ExerciseProgress exerciseId={exerciseId} workouts={workouts} />
      </div>
      <div style={{ padding: '10px 18px max(16px, env(safe-area-inset-bottom))' }}>
        <button className="btn" autoFocus onClick={close} style={{ height: 56, cursor: 'pointer' }}>Close</button>
      </div>
    </div>
  )
}
