# Macro

Personal nutrition and workout tracker. React 19 + TypeScript + Vite PWA, Firebase (Auth, Firestore, Functions, Hosting), Claude via Cloud Functions. Used one-handed on an Android phone, often in a gym with poor signal.

## Commands
- `npm test`: unit and screen tests
- `npm run test:db`: Firestore emulator tests, including security rules (needs Java and the Firebase CLI)
- `npm run build`: type check and production build
- `npm run lint`

## Rules
- **This repo is public.** Never commit personal data: addresses, order history, exports, screenshots, health details or API keys. Test with invented data.
- All data lives under `/users/{uid}/...`. A new collection needs a rule in `firestore.rules` and an emulator test.
- Saves must work offline: go through `src/lib/repo/settleWrite.ts` and never block on the server.
- Keep calculations in pure, tested functions under `src/lib`. Use Claude for judgement and wording, never for arithmetic.
- Claude is only called from Cloud Functions, and every callable checks `requireAllowedUser`.
- Dietary preference must be respected in every food suggestion.
- Reuse the tokens and classes in `src/styles/macro.css`. Touch targets at least 44px on workout screens.
- Explain exercises in plain English, without gym jargon.
- Prefer one clear recommendation to a list of options.

## Workflow
- Branch from up-to-date `main`, one brief per branch, and open a pull request.
- Before finishing: tests, build and lint pass, and new screens are checked at phone size.
- Ask before merging, deploying, or changing stored user data. Merging to `main` deploys the site automatically; rules and functions are deployed by hand. If `firestore.rules` changed, the site deploy waits: deploy the rules, then run the `Deploy site` workflow.
- Planned work is in `docs/briefs/`. Update its status table in the same pull request.
