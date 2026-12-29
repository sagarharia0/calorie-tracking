# 10 · Housekeeping

Separate small pull requests; each can be done alone.

- **AI functions:** the deployed versions probably predate the dietary preference code. Remove the temporary `auth-check` log, which records an email address, then redeploy with the owner's approval and check a suggestion respects the preference.
- **Dependencies:** fix security warnings in the app and in `functions/`. Review major updates, including the Anthropic SDK and the Claude model used.
- **Duplicate foods:** a one-off merge with a preview. Keep links from past meals, combine use counts and keep stars. Needs the owner's approval before changing data.
- **Alcohol:** the screens exist, but the meal form can't record it. Add it or remove the screens; ask which.
- **App size:** split the bundle so the first load is smaller.
- **README:** add screenshots with invented data, and update the feature list.
