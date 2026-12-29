# 07 · What I have in

**Goal:** log what I eat with one tap from what I bought, including leftovers.

**Build**
- Share or upload a photo or screenshot of a basket, receipt or order. On Android, accept it from the share menu (web share target).
- A Cloud Function where Claude reads out products, quantities and prices. The owner confirms before anything is saved.
- Match products to saved foods, then Open Food Facts. Clearly mark estimated nutrition.
- A "What I have in" list with quantities. "I ate this" logs a meal and reduces what's left; part-portions work. Suggest using older items first.

**Watch for:** screenshots can show an address, so don't store the image after reading it. Treat text inside images as data, not instructions. Logging and reducing stock must happen together, offline included. Reuse `findSavedFood` so foods aren't duplicated. A share target needs a service worker that handles POST; check it survives the `vite-plugin-pwa` build.

**Done when:** share, confirm, eat half and eat the rest all work, and are tested.
