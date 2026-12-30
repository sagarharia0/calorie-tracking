// How to do each plan exercise: short cues, common mistakes and, where a
// picture passed the check in docs/image-credits.md, a start and halfway frame.
// Cues are written from the coaching source named on each exercise.

export type CuePart = 'Set-up' | 'Grip' | 'Path' | 'Finish'
export type Cue = { part: CuePart; text: string }

// Drawn over one frame, in that picture's own pixels.
export type Overlay = {
  frame: 'start' | 'end'
  label: { text: string; x: number; y: number }
  arrows?: [x1: number, y1: number, x2: number, y2: number][]
  lines?: [x1: number, y1: number, x2: number, y2: number][]
  dots?: [x: number, y: number][]
}

export type Technique = {
  cues: Cue[]
  mistakes: string[]
  source: { name: 'NASM' | 'StrengthLog' | 'BarBend'; url: string }
  picture?: { width: number; height: number; overlay?: Overlay } // absent means no picture passed the check
}

const nasm = (page: string): Technique['source'] => ({
  name: 'NASM', url: `https://www.nasm.org/resource-center/exercise-library/${page}`,
})
const strengthLog = (page: string): Technique['source'] => ({
  name: 'StrengthLog', url: `https://www.strengthlog.com/${page}/`,
})
const cues = (setUp: string, grip: string, path: string, finish: string): Cue[] => [
  { part: 'Set-up', text: setUp },
  { part: 'Grip', text: grip },
  { part: 'Path', text: path },
  { part: 'Finish', text: finish },
]

const TECHNIQUE: Record<string, Technique> = {
  'lat-pulldown': {
    cues: cues(
      'Thighs snug under the pad, chest up',
      'Palms forward, just wider than your shoulders',
      'Lead with your elbows, straight down',
      'Bar to upper chest, then ease up',
    ),
    mistakes: ['Swinging back to move the weight', 'Letting the bar fly back up'],
    source: strengthLog('lat-pulldown-with-pronated-grip'),
    picture: {
      width: 618, height: 640,
      overlay: { frame: 'end', arrows: [[70, 335, 70, 425], [372, 325, 372, 415]], label: { text: 'Elbows down', x: 20, y: 465 } },
    },
  },
  'pull-up': {
    cues: cues(
      'Hang with straight arms, body still',
      'Palms forward, just wider than your shoulders',
      'Drive your elbows down to your sides',
      'Chin over the bar, then lower slowly',
    ),
    mistakes: ['Swinging or kicking to get up', 'Dropping down instead of lowering'],
    source: nasm('pull-up'),
    picture: { width: 496, height: 640 },
  },
  'chest-supported-row': {
    cues: cues(
      'Bench at 45°, chest on the pad',
      'Dumbbells hanging straight down from your shoulders',
      'Pull up and back towards your hips',
      'Squeeze your shoulder blades, then lower slowly',
    ),
    mistakes: ['Lifting your chest off the bench', 'Jerking the weights up'],
    source: strengthLog('chest-supported-dumbbell-row'),
    picture: {
      width: 640, height: 538,
      overlay: { frame: 'end', arrows: [[285, 225, 265, 130]], label: { text: 'Elbows up and back', x: 30, y: 105 } },
    },
  },
  'seated-row': {
    cues: cues(
      'Sit tall, chest out, knees slightly bent',
      'Hold the narrow handle, palms facing',
      'Pull to your lower stomach, elbows close',
      'Straighten your arms slowly to return',
    ),
    mistakes: ['Rocking back and forth to pull', 'Rounding your back as you reach forward'],
    source: strengthLog('cable-close-grip-seated-row'),
    picture: {
      width: 640, height: 442,
      overlay: { frame: 'end', arrows: [[330, 165, 180, 165]], label: { text: 'Pull to your stomach', x: 185, y: 140 } },
    },
  },
  'incline-db-press': {
    cues: cues(
      'Bench at 30°, feet flat on the floor',
      'Dumbbells at chest height, wrists straight',
      'Elbows halfway out from your body, not wide',
      'Press up, then lower slowly to chest',
    ),
    mistakes: ['Bench too steep, so shoulders take over', 'Arching your lower back off the bench'],
    source: nasm('two-arm-incline-dumbbell-chest-press'),
    picture: { width: 640, height: 632 },
  },
  'bench-press': {
    cues: cues(
      'Shoulder blades back and down, feet flat',
      'Hands just wider than your shoulders',
      'Lower the bar to your mid chest',
      'Press up until your arms are straight',
    ),
    mistakes: ['Bouncing the bar off your chest', 'Thumbs not wrapped around the bar'],
    source: strengthLog('bench-press'),
  },
  'chest-press-machine': {
    cues: cues(
      'Seat height: handles level with mid chest',
      'Shoulders back and down against the pad',
      'Push forward, elbows halfway out from your body',
      'Stop just before your elbows lock',
    ),
    mistakes: ['Elbows flared out wide', 'Letting the weight pull you back fast'],
    source: nasm('chest-press-machine'),
    picture: { width: 626, height: 640 },
  },
  'lateral-raise': {
    cues: cues(
      'Stand tall, dumbbells by your sides',
      'Palms facing in, elbows slightly bent',
      'Raise out to the sides, not forwards',
      'Stop at shoulder height, then lower slowly',
    ),
    mistakes: ['Swinging your body to lift', 'Raising above shoulder height'],
    source: strengthLog('dumbbell-lateral-raise'),
    picture: { width: 640, height: 528 },
  },
  'cable-lateral-raise': {
    cues: cues(
      'Stand side-on, close to the low cable',
      'Hold it in the hand furthest away',
      'Raise your arm straight out to the side',
      'Stop at shoulder height, then lower slowly',
    ),
    mistakes: ['Leaning away to move the weight', 'Raising above shoulder height'],
    source: strengthLog('cable-lateral-raise'),
  },
  'reverse-fly-machine': {
    cues: cues(
      'Face the pad with your chest against it',
      'Handles at shoulder height, elbows slightly bent',
      'Open your arms out and back',
      'Return slowly until your hands nearly meet',
    ),
    mistakes: ['Bending your elbows to pull instead', 'Shrugging your shoulders up'],
    source: strengthLog('reverse-machine-fly'),
    picture: { width: 540, height: 640 },
  },
  'face-pull': {
    cues: cues(
      'Cable at eye height or above, step back',
      'One end of the rope in each hand',
      'Pull towards your eyes, elbows high and wide',
      'Hands beside your face, then straighten slowly',
    ),
    mistakes: ['Shrugging your shoulders up', 'Going too heavy and leaning back'],
    source: nasm('face-pull'),
    picture: { width: 640, height: 620 },
  },
  'biceps-curl': {
    cues: cues(
      'Stand tall, arms hanging by your sides',
      'Palms facing forward, then up',
      'Bend your elbows, keep your upper arms still',
      'Dumbbells near your shoulders, then lower slowly',
    ),
    mistakes: ['Swinging your body to lift', 'Letting your elbows drift back'],
    source: strengthLog('dumbbell-curl'),
    picture: {
      width: 384, height: 640,
      overlay: { frame: 'end', dots: [[137, 222], [276, 222]], label: { text: 'Elbows stay here', x: 100, y: 290 } },
    },
  },
  'hammer-curl': {
    cues: cues(
      'Stand tall, arms hanging by your sides',
      'Palms facing each other, thumbs up',
      'Bend your elbows, keep your upper arms still',
      'Dumbbells near your shoulders, then lower slowly',
    ),
    mistakes: ['Twisting your wrists on the way up', 'Swinging your body to lift'],
    source: strengthLog('hammer-curl'),
    picture: {
      width: 510, height: 640,
      overlay: { frame: 'end', dots: [[194, 238]], label: { text: 'Elbows stay here', x: 10, y: 300 } },
    },
  },
  'cable-curl': {
    cues: cues(
      'Face the low cable, one step back',
      'Palms up, hands shoulder-width apart',
      'Bend your elbows, keep your upper arms still',
      'Bar near your chest, then lower slowly',
    ),
    mistakes: ['Letting your elbows drift back', 'Leaning back to move the weight'],
    source: strengthLog('cable-curl-with-bar'),
    picture: {
      width: 388, height: 640,
      overlay: { frame: 'end', dots: [[168, 226]], label: { text: 'Elbows stay here', x: 10, y: 290 } },
    },
  },
  'triceps-pushdown': {
    cues: cues(
      'Face the high cable, elbows by your sides',
      'Palms down, bar at upper chest height',
      'Push straight down, moving only your forearms',
      'Arms fully straight, then ease back up',
    ),
    mistakes: ['Elbows drifting away from your sides', 'Leaning your body weight onto the bar'],
    source: strengthLog('tricep-pushdown-with-bar'),
    picture: {
      width: 366, height: 640,
      overlay: { frame: 'start', dots: [[68, 256]], label: { text: 'Elbows stay here', x: 10, y: 325 } },
    },
  },
  'overhead-triceps': {
    cues: cues(
      'Rope on the low cable, face away',
      'Hold the rope behind your head',
      'Upper arms by your ears, elbows still',
      'Straighten your arms, then bend slowly',
    ),
    mistakes: ['Elbows drifting out wide', 'Arching your lower back'],
    source: strengthLog('overhead-cable-triceps-extension'),
  },
  squat: {
    cues: cues(
      'Bar on your upper back, feet shoulder-width',
      'Hands just wider than your shoulders',
      'Sit down and back, knees pointing over toes',
      'Push the floor away to stand',
    ),
    mistakes: ['Knees caving inwards', 'Heels lifting off the floor'],
    source: strengthLog('squat'),
    picture: {
      width: 640, height: 634,
      overlay: { frame: 'end', arrows: [[225, 400, 135, 400]], label: { text: 'Hips back', x: 85, y: 445 } },
    },
  },
  'leg-press': {
    cues: cues(
      'Back and head flat against the pad',
      'Feet hip-width apart, hold the side handles',
      'Lower until your knees are at 90°',
      'Push back, stopping before your knees lock',
    ),
    mistakes: ['Knees caving inwards', 'Going so deep your hips lift'],
    source: nasm('leg-press'),
    picture: { width: 640, height: 528 },
  },
  'goblet-squat': {
    cues: cues(
      'Feet hip-width apart, stand tall',
      'Cup the top of the dumbbell, chest height',
      'Sit down between your knees, chest up',
      'Thighs level with the floor, then stand',
    ),
    mistakes: ['Knees caving inwards', 'Letting the weight drift away from you'],
    source: nasm('goblet-squat'),
    picture: {
      width: 528, height: 640,
      overlay: { frame: 'end', lines: [[128, 390, 202, 292]], label: { text: 'Chest up', x: 40, y: 280 } },
    },
  },
  'supported-split-squat': {
    cues: cues(
      'One long step forward, both feet planted',
      'One hand lightly on the rack',
      'Drop your back knee straight down',
      'Push through your front foot to stand',
    ),
    mistakes: ['Front knee caving inwards', 'Pulling yourself up with your arm'],
    source: { name: 'BarBend', url: 'https://barbend.com/split-squat-form/' },
  },
  'romanian-deadlift': {
    cues: cues(
      'Feet hip-width, knees slightly bent',
      'Hands just outside your thighs',
      'Push hips back, bar close to legs',
      'Stop at the stretch, drive hips forward',
    ),
    mistakes: ['Rounding your lower back', 'Bending your knees into a squat'],
    source: nasm('romanian-deadlift-barbell'),
    picture: {
      width: 620, height: 640,
      overlay: { frame: 'end', lines: [[172, 252, 312, 148]], arrows: [[170, 325, 80, 325]], label: { text: 'Flat back, hips back', x: 20, y: 120 } },
    },
  },
  'db-romanian-deadlift': {
    cues: cues(
      'Feet hip-width, knees slightly bent',
      'Dumbbells close to your thighs, arms straight',
      'Push hips back, weights close to legs',
      'Stop at the stretch, drive hips forward',
    ),
    mistakes: ['Rounding your lower back', 'Bending your knees into a squat'],
    source: nasm('dumbbell-romanian-deadlift'),
    picture: {
      width: 516, height: 640,
      overlay: { frame: 'end', lines: [[110, 252, 228, 162]], arrows: [[106, 330, 20, 330]], label: { text: 'Flat back, hips back', x: 15, y: 95 } },
    },
  },
  'leg-curl': {
    cues: cues(
      'Knees level with the machine’s hinge',
      'Lower pad behind your legs, above the ankles',
      'Pull your heels down and under you',
      'Let the weight back slowly',
    ),
    mistakes: ['Hips sliding or lifting off the seat', 'Letting the weight swing back up'],
    source: strengthLog('seated-leg-curl'),
  },
  'lying-leg-curl': {
    cues: cues(
      'Face down, pad just above your ankles',
      'Hold the handles, hips on the bench',
      'Curl your heels towards your bottom',
      'Lower slowly until legs are almost straight',
    ),
    mistakes: ['Hips lifting off the bench', 'Jerking the weight up'],
    source: nasm('lying-leg-curl'),
    picture: {
      width: 640, height: 348,
      overlay: { frame: 'end', arrows: [[345, 35, 345, 95]], label: { text: 'Hips stay down', x: 250, y: 25 } },
    },
  },
  'calf-raise': {
    cues: [
      { part: 'Set-up', text: 'Balls of your feet on the edge' },
      { part: 'Path', text: 'Lower your heels, then push up' },
      { part: 'Finish', text: 'Right up on your toes, legs straight' },
    ],
    mistakes: ['Bouncing at the bottom', 'Bending your knees to help'],
    source: strengthLog('standing-calf-raise'),
    picture: {
      width: 334, height: 640,
      overlay: { frame: 'end', arrows: [[110, 560, 110, 480]], label: { text: 'Heels high', x: 15, y: 460 } },
    },
  },
  'leg-press-calf-raise': {
    cues: [
      { part: 'Set-up', text: 'Balls of your feet on the bottom edge' },
      { part: 'Path', text: 'Heels hang off, legs nearly straight' },
      { part: 'Finish', text: 'Push with your toes, then return slowly' },
    ],
    mistakes: ['Bending your knees to push', 'Rushing with short, bouncy reps'],
    source: nasm('leg-press-calf-raise'),
  },
}

// Undefined for exercises added by name.
export const getTechnique = (exerciseId: string): Technique | undefined =>
  Object.hasOwn(TECHNIQUE, exerciseId) ? TECHNIQUE[exerciseId] : undefined

// The card shows one cue at a time, moving on with each set ticked off.
export const cueForSet = (t: Technique, setsDone: number): Cue => t.cues[setsDone % t.cues.length]
