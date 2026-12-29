# 02 · Breathing pacer

**Goal:** follow breathing and rep speed from a phone propped nearby, without reading.

**Build**
- A full-screen pacer opened from any plan exercise in `TrainSession.tsx`: a large shape that grows on the in-breath and shrinks on the out-breath, one word ("In", "Out"), and the rep count.
- Tempo per exercise in `src/lib/training/plan.ts`. Default: in while lowering for about 3 seconds, out while lifting for about 1. Pulling exercises start with the lift, so handle the order.
- For heavy squats and deadlifts, cue a breath and brace before each rep. Add a short note that anyone with high blood pressure should avoid holding their breath.
- Countdown before the first rep. Optional vibration on each change. Stops at the target reps, then offers to tick the set.
- During rest, optional slower breathing beside the existing timer.

**Watch for:** timing must come from the clock, not accumulated intervals. Keep the screen awake with `useWakeLock`. Respect reduced motion. A set must still be loggable without the pacer.

**Done when:** phase timing is unit tested, and it's readable from two metres at phone size.
