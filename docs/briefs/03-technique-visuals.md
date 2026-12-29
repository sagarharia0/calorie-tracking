# 03 · Technique visuals

**Goal:** a glance before a set shows how to stand, grip, bend and lean.

**Images:** use https://github.com/hitmanrepo/open-exercise-illustrations (CC0, start and end frames). They're AI-generated and unreviewed, so check each one's position, grip and equipment against a reputable coaching source, and leave out any that are wrong. Don't use free-exercise-db photos; their origin is unclear. Record sources in `docs/image-credits.md`.

**Build**
- For each plan exercise and its swaps: start and end images that crossfade, 3 or 4 cues of up to 8 words (set-up, grip, path, finish) and 1 or 2 common mistakes.
- Simple SVG overlays where they help: back angle, elbow path, hip direction.
- One rotating cue on the exercise card, and the full view one tap away.
- Exercises added by name need no visuals.

**Watch for:** the images must work offline without slowing the first load. The precache in `vite.config.ts` doesn't include WebP today. Load only the images used.

**Done when:** every plan exercise is covered or listed as a gap, each has a coaching source, and it works in flight mode.
