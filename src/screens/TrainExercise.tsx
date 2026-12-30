import { useNavigate, useSearchParams } from 'react-router-dom'
import { ExerciseProgress } from '../components/training/ExerciseProgress'
import { FoodBeside } from '../components/training/FoodBeside'
import { Icon } from '../components/ui/Icon'
import { Screen } from '../components/ui/Screen'
import { useWorkouts } from '../hooks/useWorkouts'
import { exerciseName } from '../lib/training/stats'

export default function TrainExercise() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { workouts, error } = useWorkouts()
  const id = params.get('id') ?? ''

  return (
    <Screen label="Exercise progress">
      <div className="appbar">
        <button
          className="pill"
          aria-label="Back to Train"
          onClick={() => navigate('/train')}
          style={{ border: 0, height: 44, background: 'transparent', cursor: 'pointer' }}
        >
          <Icon name="back" size={18} />
        </button>
        <div style={{ fontSize: 16, fontWeight: 700, textAlign: 'center' }}>{exerciseName(id, workouts ?? [])}</div>
        <div style={{ width: 38 }} />
      </div>
      <div className="scroll" style={{ flex: 1, padding: '8px 18px 24px' }}>
        {workouts ? (
          <ExerciseProgress exerciseId={id} workouts={workouts}>
            <FoodBeside exerciseId={id} workouts={workouts} />
          </ExerciseProgress>
        ) : error ? (
          <div className="card chip-fat" role="alert" style={{ padding: 12, fontWeight: 600 }}>
            Couldn't load your workout history. Try again when you have signal.
          </div>
        ) : (
          <div className="muted" style={{ fontSize: 13, fontWeight: 600 }}>Loading…</div>
        )}
      </div>
    </Screen>
  )
}
