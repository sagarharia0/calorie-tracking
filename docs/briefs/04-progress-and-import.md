# 04 · Progress charts and Strong import

**Goal:** see each exercise improving over time, starting from existing history.

**Build**
- A page per exercise, opened from the session and from history: top weight, estimated one-rep max, total weight lifted, and every session's sets and reps.
- Estimated max with the Epley formula, from sets of 12 reps or fewer. Label it an estimate. For bodyweight exercises chart reps.
- Import a Strong CSV in Settings: preview, match names to the catalogue in `plan.ts`, keep the rest as custom exercises, then save.

**Watch for:** Strong's columns vary by version, so use the owner's real export to learn the format, but never commit it. Importing twice must not duplicate: derive stable ids. Check kg against lb, per-dumbbell against combined weight, and warm-up sets. `subscribeToWorkouts` loads 300 workouts, which an import could exceed. Imported workouts have no plan day, so they must not affect the A/B/C rotation.

**Done when:** calculations and import are tested with invented data, and re-importing changes nothing.
