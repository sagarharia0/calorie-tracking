# 11 · Design revamp

**Goal:** the app looks and feels professionally made, and its layout suits everything it now does: food, workouts, technique, progress and coaching. It was designed as a macro tracker only.

**Step 1: review.** Go through every screen at phone size with invented data. List what looks amateur, what is inconsistent, and what takes too many taps. Check whether the five tabs still suit the wider scope, and what Today should show on a training day.

**Step 2: mock-ups.** Build three clearly different directions as standalone HTML files in `docs/design/`, at phone size. Each shows the same five screens so they can be compared: Today, adding a meal, a workout in progress, the breathing pacer, and Insights. Include one page that shows all three side by side. Recommend one and say why.

**Step 3: stop for the owner to choose.** No app code changes before this.

**Step 4: build.** Move the chosen style into the tokens and classes in `src/styles/macro.css` first, then change screens in small pull requests, a few at a time. Replace inline styles with shared classes and components along the way.

**Keep:** one-handed use, 44px touch targets, large text on workout screens, readable contrast in a bright gym, reduced motion, offline use, and plain English.

**Watch for:** no change to calculations or stored data. Invented data only in mock-ups, because this repo is public. Fonts must work offline.

**Best done after** 04 to 08, so it covers the finished set of screens. Steps 1 to 3 can happen sooner, so later briefs follow the chosen style.

**Done when:** the owner has picked a direction, every screen uses it, and each has been checked at phone size.
