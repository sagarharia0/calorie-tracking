import { describe, expect, it } from 'vitest'
import { nextPlanDay } from './progress'
import { NotStrongExport, matchExercise, parseCsv, parseStrong, toWorkouts, type ImportChoices } from './strongImport'

// Invented data in the layouts different versions of Strong use.
const COMMA = `Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE
2025-03-01 18:05:09,"Evening, heavy",1h 5m,Bench Press (Barbell),W,20,10,0,0,,,
2025-03-01 18:05:09,"Evening, heavy",1h 5m,Bench Press (Barbell),1,60,8,0,0,"said ""easy""
over two lines",,
2025-03-01 18:05:09,"Evening, heavy",1h 5m,Bench Press (Barbell),2,60.0,7.0,0,0,,,8
2025-03-01 18:05:09,"Evening, heavy",1h 5m,Bench Press (Barbell),Rest Timer,0,0,0,120,,,
2025-03-01 18:05:09,"Evening, heavy",1h 5m,Bicep Curl (Dumbbell),1,24,10,0,0,,,
2025-03-01 18:05:09,"Evening, heavy",1h 5m,Plank,1,0,0,0,60,,,
2025-02-01 07:00:00,Morning,45m,Zottman Curl,1,10,12,0,0,,,
not a date,Morning,45m,Zottman Curl,1,10,12,0,0,,,
`
const SEMICOLON = `\uFEFFWorkout #;Date;Workout Name;Duration (sec);Exercise Name;Set Order;Weight (kg);Reps;RPE;Distance (meters);Seconds;Notes;Workout Notes\r
"1";"2025-03-01 18:05:09";"Evening";"3900";"Bench Press (Barbell)";"1";"62,5";"8";"";"";"";"";""\r
`
const choices = (over: Partial<ImportChoices> = {}): ImportChoices => ({
  matches: { 'Bench Press (Barbell)': 'bench-press', 'Bicep Curl (Dumbbell)': 'biceps-curl' },
  unit: 'kg', dumbbells: 'each', ...over,
})

it('reads quotes, line breaks and either separator', () => {
  expect(parseCsv('a,b\n"1,2","x ""y""\nz"\n\n').rows).toEqual([['a', 'b'], ['1,2', 'x "y"\nz']])
  expect(parseCsv('a;b\r\n1,5;2').rows).toEqual([['a', 'b'], ['1,5', '2']])
})

describe('parseStrong', () => {
  it('keeps working sets and counts what it leaves out', () => {
    const p = parseStrong(COMMA)
    expect(p).toMatchObject({ unitKnown: false, warmUps: 1, withoutReps: 1, unreadable: 1 })
    expect(p.workouts.map((w) => w.name)).toEqual(['Morning', 'Evening, heavy'])
    expect(p.exercises[0]).toMatchObject({ name: 'Bench Press (Barbell)', sets: 2, topWeight: 60 })
  })

  it('reads the semicolon version, where the unit is in the header', () => {
    const p = parseStrong(SEMICOLON)
    expect(p.unitKnown).toBe(true)
    // The unit in the file wins over the one picked on screen.
    const [w] = toWorkouts(p, choices({ unit: 'lb' }))
    expect(w.exercises[0].sets).toEqual([{ kg: 62.5, reps: 8 }])
    expect(w.finishedAt.toMillis() - w.startedAt.toMillis()).toBe(3900_000)
  })

  it('uses a unit column when there is one', () => {
    const p = parseStrong('Date,Workout Name,Exercise Name,Set Order,Weight,Weight Unit,Reps\n' +
      '2025-01-01 10:00:00,A,Squat (Barbell),1,100,lbs,5\n')
    expect(p.unitKnown).toBe(true)
    expect(toWorkouts(p, choices())[0].exercises[0].sets[0].kg).toBe(45.36)
  })

  it('refuses other files', () => {
    for (const text of ['', 'a,b\n1,2', 'Date,Amount\n2025-01-01,3']) {
      expect(() => parseStrong(text)).toThrow(NotStrongExport)
    }
  })
})

describe('toWorkouts', () => {
  it('matches the catalogue and keeps the rest under their own name', () => {
    const [morning, evening] = toWorkouts(parseStrong(COMMA), choices())
    expect(morning.exercises).toEqual([
      { exerciseId: 'custom:zottman curl', name: 'Zottman Curl', sets: [{ kg: 10, reps: 12 }] },
    ])
    expect(evening).toMatchObject({ kind: 'strength', date: '2025-03-01', name: 'Evening, heavy' })
    expect(evening.finishedAt.toMillis() - evening.startedAt.toMillis()).toBe(65 * 60_000)
    expect(evening.exercises.map((e) => e.exerciseId)).toEqual(['bench-press', 'biceps-curl'])
  })

  it('converts pounds, and halves pairs of dumbbells only', () => {
    const [, w] = toWorkouts(parseStrong(COMMA), choices({ unit: 'lb', dumbbells: 'both' }))
    expect(w.exercises.map((e) => e.sets[0].kg)).toEqual([27.22, 5.44])
  })

  it('ignores the length when the timer was left running', () => {
    const [w] = toWorkouts(parseStrong(SEMICOLON.replace('3900', '88000')), choices())
    expect(w.finishedAt.toMillis()).toBe(w.startedAt.toMillis())
  })

  it('gives the same workout the same id every time, even renamed or in the other layout', () => {
    const ids = (text: string) => toWorkouts(parseStrong(text), choices()).map((w) => w.id)
    expect(ids(COMMA)).toEqual(['strong-20250201-070000', 'strong-20250301-180509'])
    expect(ids(COMMA.replaceAll('Evening', 'Renamed'))).toEqual(ids(COMMA))
    expect(ids(SEMICOLON)).toEqual(['strong-20250301-180509'])
  })

  it('leaves the A/B/C rotation alone', () => {
    const imported = toWorkouts(parseStrong(COMMA), choices()).reverse()
    expect(imported.some((w) => 'planDay' in w)).toBe(false)
    const planned = { ...imported[1], id: 'own', planDay: 'A' as const }
    expect(nextPlanDay([imported[0], planned])).toBe('B')
  })
})

it('matches only names it is sure of', () => {
  expect(matchExercise('Squat (Barbell)')).toBe('squat')
  expect(matchExercise('leg press')).toBe('leg-press')
  expect(matchExercise('Pull Up (Assisted)')).toBeNull()
  expect(matchExercise('Bench Press (Dumbbell)')).toBeNull()
})
