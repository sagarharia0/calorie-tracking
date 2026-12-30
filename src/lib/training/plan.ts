import type { PlanDayId } from '../../types/firestore'
import { BRACE_SEC, BREATH_SEC } from './pacer'

// Exercises in the same swap group train the same thing, so either will do
// when a machine is busy.
export type SwapGroup =
  | 'pulldown' | 'row' | 'press' | 'side-delt' | 'rear-delt' | 'biceps' | 'triceps'
  | 'squat' | 'hinge' | 'leg-curl' | 'calves'

// How fast one rep goes, for the breathing pacer. You breathe out on the lift
// (the effort) and in while lowering.
export type Tempo = {
  liftSec: number
  lowerSec: number
  turnSec: number // pause halfway, before the weight changes direction
  settleSec: number // rest between reps, to get back into position
  first: 'lift' | 'lower' // which half of the rep comes first
  brace?: boolean // take a breath and tighten up before each rep
}

// What your body does in each half of a rep. Short enough to read from across
// a bench, and never "in" or "out", which are the breathing words.
export type Cues = { lift: string; lower: string }

export type Exercise = {
  id: string
  name: string
  what: string // plain-English description: equipment and movement
  cues: Cues
  group: SwapGroup
  reps: [min: number, max: number]
  stepKg: number // smallest sensible weight increase
  restSec: number
  bodyweight?: boolean // kg means added weight, so blank is fine
  perDumbbell?: boolean // kg is for one of the two dumbbells
  perSide?: boolean // reps are for one arm or leg, then repeated on the other
  tempo?: Partial<Tempo> // only what differs from the usual, see tempoFor
}

const HEAVY = 150
const NORMAL = 120
const LIGHT = 60

export const EXERCISES: Exercise[] = [
  { id: 'lat-pulldown', name: 'Lat pulldown', what: 'Cable machine: pull the wide bar down to your upper chest.', cues: { lift: 'Pull down', lower: 'Ease up' }, group: 'pulldown', reps: [8, 12], stepKg: 5, restSec: NORMAL },
  { id: 'pull-up', name: 'Pull-up', what: 'Hang from a bar and pull your chest up. Weight is anything you add.', cues: { lift: 'Pull up', lower: 'Lower' }, group: 'pulldown', reps: [5, 10], stepKg: 2.5, restSec: NORMAL, bodyweight: true },
  { id: 'chest-supported-row', name: 'Chest-supported row', what: 'Lie face down on an incline bench and row two dumbbells. Weight is per dumbbell.', cues: { lift: 'Pull up', lower: 'Lower' }, group: 'row', reps: [8, 12], stepKg: 2, restSec: NORMAL, perDumbbell: true },
  { id: 'seated-row', name: 'Seated cable row', what: 'Sit at the low cable and pull the handle to your stomach.', cues: { lift: 'Pull back', lower: 'Ease forward' }, group: 'row', reps: [8, 12], stepKg: 5, restSec: NORMAL },
  { id: 'incline-db-press', name: 'Incline dumbbell press', what: 'Press two dumbbells from a bench set at about 30°. Weight is per dumbbell.', cues: { lift: 'Push up', lower: 'Lower' }, group: 'press', reps: [8, 12], stepKg: 2, restSec: NORMAL, perDumbbell: true },
  { id: 'bench-press', name: 'Bench press', what: 'Barbell press lying flat. Include the 20 kg bar in the weight.', cues: { lift: 'Push up', lower: 'Lower' }, group: 'press', reps: [6, 10], stepKg: 2.5, restSec: NORMAL },
  { id: 'chest-press-machine', name: 'Chest press machine', what: 'Seated machine: push the handles away from your chest.', cues: { lift: 'Push', lower: 'Ease back' }, group: 'press', reps: [8, 12], stepKg: 5, restSec: NORMAL, tempo: { first: 'lift' } },
  { id: 'lateral-raise', name: 'Lateral raise', what: 'Raise light dumbbells out to your sides, up to shoulder height. Weight is per dumbbell.', cues: { lift: 'Raise', lower: 'Lower' }, group: 'side-delt', reps: [12, 15], stepKg: 1, restSec: LIGHT, perDumbbell: true },
  { id: 'cable-lateral-raise', name: 'Cable lateral raise', what: 'The same side raise, one arm at a time from a low cable.', cues: { lift: 'Raise', lower: 'Lower' }, group: 'side-delt', reps: [12, 15], stepKg: 1.25, restSec: LIGHT, perSide: true },
  { id: 'reverse-fly-machine', name: 'Reverse fly machine', what: 'Rear shoulders. Sit facing the pad of the pec fly machine and open your arms backwards.', cues: { lift: 'Open arms', lower: 'Ease back' }, group: 'rear-delt', reps: [12, 15], stepKg: 5, restSec: LIGHT },
  { id: 'face-pull', name: 'Face pull', what: 'Rear shoulders. Pull a rope from a high cable towards your eyes.', cues: { lift: 'Pull', lower: 'Ease back' }, group: 'rear-delt', reps: [12, 15], stepKg: 2.5, restSec: LIGHT },
  { id: 'biceps-curl', name: 'Dumbbell curl', what: 'Curl two dumbbells, palms facing up. Weight is per dumbbell.', cues: { lift: 'Curl up', lower: 'Lower' }, group: 'biceps', reps: [10, 15], stepKg: 1, restSec: LIGHT, perDumbbell: true },
  { id: 'hammer-curl', name: 'Hammer curl', what: 'Curl two dumbbells, palms facing each other. Weight is per dumbbell.', cues: { lift: 'Curl up', lower: 'Lower' }, group: 'biceps', reps: [10, 15], stepKg: 1, restSec: LIGHT, perDumbbell: true },
  { id: 'cable-curl', name: 'Cable curl', what: 'Curl a bar from the low cable.', cues: { lift: 'Curl up', lower: 'Lower' }, group: 'biceps', reps: [10, 15], stepKg: 2.5, restSec: LIGHT },
  { id: 'triceps-pushdown', name: 'Triceps pushdown', what: 'Push a rope or bar down from a high cable, elbows still.', cues: { lift: 'Push down', lower: 'Ease up' }, group: 'triceps', reps: [10, 15], stepKg: 2.5, restSec: LIGHT },
  { id: 'overhead-triceps', name: 'Overhead cable extension', what: 'Face away from the cable and straighten your arms overhead.', cues: { lift: 'Straighten', lower: 'Bend' }, group: 'triceps', reps: [10, 15], stepKg: 2.5, restSec: LIGHT },
  { id: 'squat', name: 'Barbell squat', what: 'Bar across your upper back, sit down and stand up. Include the 20 kg bar.', cues: { lift: 'Stand up', lower: 'Go down' }, group: 'squat', reps: [6, 10], stepKg: 2.5, restSec: HEAVY, tempo: { brace: true } },
  { id: 'leg-press', name: 'Leg press', what: 'Sit in the machine and push the platform away. Weight is the plates you add.', cues: { lift: 'Push', lower: 'Bend knees' }, group: 'squat', reps: [10, 15], stepKg: 10, restSec: NORMAL },
  { id: 'goblet-squat', name: 'Goblet squat', what: 'Hold one dumbbell at your chest and squat.', cues: { lift: 'Stand up', lower: 'Go down' }, group: 'squat', reps: [10, 15], stepKg: 2, restSec: NORMAL },
  { id: 'supported-split-squat', name: 'Supported split squat', what: 'One foot forward, both feet on the floor, one hand on a rack for balance. Start with no weight. Reps are per leg.', cues: { lift: 'Stand up', lower: 'Go down' }, group: 'squat', reps: [8, 12], stepKg: 2, restSec: NORMAL, bodyweight: true, perSide: true },
  { id: 'romanian-deadlift', name: 'Romanian deadlift', what: 'Hold a bar, push your hips back until your hamstrings stretch, then stand. Include the 20 kg bar.', cues: { lift: 'Stand up', lower: 'Hips back' }, group: 'hinge', reps: [8, 12], stepKg: 2.5, restSec: NORMAL, tempo: { brace: true } },
  { id: 'db-romanian-deadlift', name: 'Dumbbell Romanian deadlift', what: 'The same hip hinge holding two dumbbells. Weight is per dumbbell.', cues: { lift: 'Stand up', lower: 'Hips back' }, group: 'hinge', reps: [8, 12], stepKg: 2, restSec: NORMAL, perDumbbell: true },
  { id: 'leg-curl', name: 'Seated leg curl', what: 'Machine for the backs of your thighs: pull the pad down and under.', cues: { lift: 'Curl down', lower: 'Ease up' }, group: 'leg-curl', reps: [10, 15], stepKg: 5, restSec: LIGHT },
  { id: 'lying-leg-curl', name: 'Lying leg curl', what: 'Lie face down and curl the pad towards you.', cues: { lift: 'Curl up', lower: 'Lower' }, group: 'leg-curl', reps: [10, 15], stepKg: 5, restSec: LIGHT },
  { id: 'calf-raise', name: 'Standing calf raise', what: 'Rise onto your toes, in a machine or on a step.', cues: { lift: 'Rise up', lower: 'Lower' }, group: 'calves', reps: [10, 15], stepKg: 5, restSec: LIGHT, bodyweight: true },
  { id: 'leg-press-calf-raise', name: 'Leg press calf raise', what: 'On the leg press, push with just the balls of your feet.', cues: { lift: 'Push', lower: 'Ease back' }, group: 'calves', reps: [10, 15], stepKg: 10, restSec: LIGHT },
]

const byId = new Map(EXERCISES.map((e) => [e.id, e]))
export const getExercise = (id: string): Exercise | undefined => byId.get(id)

// These start at the top with the weight held up. Everything else, such as
// pulling and curling, starts with the effort.
const LOWER_FIRST: SwapGroup[] = ['press', 'squat', 'hinge']

export const tempoFor = (ex: Exercise): Tempo => ({
  liftSec: 1,
  lowerSec: 3,
  // A braced lift already has a breath before each rep, and the bottom of a
  // heavy squat is no place to wait.
  turnSec: ex.tempo?.brace ? 0 : 1,
  settleSec: ex.tempo?.brace ? 1 : 2,
  first: LOWER_FIRST.includes(ex.group) ? 'lower' : 'lift',
  ...ex.tempo,
})

export const alternativesFor = (id: string): Exercise[] => {
  const group = byId.get(id)?.group
  return EXERCISES.filter((e) => e.group === group && e.id !== id)
}

export type PlanDay = {
  id: PlanDayId
  name: string
  exercises: { id: string; sets: number }[]
}

// Every session opens with back or legs and closes with arms or shoulders,
// and each muscle group is trained about twice a week.
export const PLAN: PlanDay[] = [
  {
    id: 'A',
    name: 'Back width + chest',
    exercises: [
      { id: 'lat-pulldown', sets: 3 },
      { id: 'incline-db-press', sets: 5 },
      { id: 'chest-supported-row', sets: 3 },
      { id: 'lateral-raise', sets: 3 },
      { id: 'biceps-curl', sets: 2 },
      { id: 'triceps-pushdown', sets: 2 },
    ],
  },
  {
    id: 'B',
    name: 'Legs + arms',
    exercises: [
      { id: 'squat', sets: 5 },
      { id: 'romanian-deadlift', sets: 3 },
      { id: 'leg-curl', sets: 2 },
      { id: 'hammer-curl', sets: 3 },
      { id: 'overhead-triceps', sets: 3 },
      { id: 'calf-raise', sets: 2 },
    ],
  },
  {
    id: 'C',
    name: 'Back + chest + legs',
    exercises: [
      { id: 'seated-row', sets: 3 },
      { id: 'bench-press', sets: 3 },
      { id: 'leg-press', sets: 3 },
      { id: 'lat-pulldown', sets: 2 },
      { id: 'reverse-fly-machine', sets: 2 },
      { id: 'lateral-raise', sets: 2 },
      { id: 'biceps-curl', sets: 2 },
    ],
  },
]

const WARM_UP_MIN = 5
const CHANGEOVER_SEC = 60

function setSeconds(ex: Exercise): number {
  const t = tempoFor(ex)
  const perRep = t.liftSec + t.turnSec + t.lowerSec + t.settleSec + (t.brace ? BREATH_SEC + BRACE_SEC : 0)
  return ex.reps[0] * perRep * (ex.perSide ? 2 : 1)
}

// At the pacer's usual speed and each exercise's lowest rep target, which is
// where every new weight starts. Working up to the top reps adds up to 9 minutes.
export function estimateMinutes(day: PlanDay): number {
  const sec = day.exercises.reduce((sum, { id, sets }) => {
    const ex = byId.get(id)
    return ex ? sum + sets * (setSeconds(ex) + ex.restSec) + CHANGEOVER_SEC : sum
  }, 0)
  return WARM_UP_MIN + Math.round(sec / 60)
}
