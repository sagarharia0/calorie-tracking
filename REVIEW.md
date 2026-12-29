# Review guide

Look for these, most important first:

1. **Lost or wrong data:** failed saves, offline behaviour, duplicate records, totals that drift. Saves go through `src/lib/repo/settleWrite.ts` and never wait for the server.
2. **Privacy and access:** gaps in `firestore.rules`, Cloud Functions that skip `requireAllowedUser`, personal data or keys committed to this public repo.
3. **Wrong numbers:** macros, weights, targets, dates and week boundaries.
4. **Broken phone flows:** closing the app mid-task, poor signal.
5. **Missing tests** for changed behaviour.

## What to report

- Only problems this change causes or exposes, each with a concrete way to trigger it: what the user does, what goes wrong, and what should happen.
- Skip style, naming, and anything lint or the type checker covers.
- If you can't describe how to trigger it, leave it out.
- If nothing is wrong, say so plainly in one line.
