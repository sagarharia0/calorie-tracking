# 01 · Pull request checks and review

**Goal:** every pull request is tested and reviewed before merging, including ones started from a phone.

**Build**
1. Fix the existing lint errors, so lint can be a required check. Fix causes; don't disable rules wholesale.
2. A GitHub Actions workflow on pull requests: lint, unit tests, build and emulator tests, as parallel jobs. Pin the Firebase CLI version.
3. A Claude review workflow on pull requests, using the official Claude Code action. It comments only; it never pushes, approves or merges.
4. `REVIEW.md` with the review priorities below.
5. Propose, and set up if the owner agrees: deploy the site on merge to `main` once checks pass. The build needs the `VITE_FIREBASE_*` values as Actions variables.

**Review priorities, in order**
1. Lost or wrong data: failed saves, offline behaviour, duplicate records, totals that drift
2. Privacy and access: Firestore rules, unauthenticated functions, personal data in a public repo
3. Wrong numbers: macros, weights, targets, dates and week boundaries
4. Broken phone flows: closing the app mid-task, poor signal
5. Missing tests for changed behaviour

Report only problems with a concrete way to trigger them. Skip style and anything lint covers. Say so plainly when nothing is wrong.

**Owner needed for:** adding the Claude credential as a repository secret, branch protection and any deploy credential. Workflows must not expose secrets to pull requests from forks.

**Done when:** a test pull request with a deliberate bug fails the checks or gets a useful comment, and a clean one passes.
