# 08 · What to buy

**Goal:** one good answer to "what should I order?" that hits protein, fits the budget and isn't the same lunch again.

**Build**
- Learn usual items from past orders, imported through brief 07's reader. Orders stay in Firestore and never enter the repo.
- Inputs: macros left today, training day or not, what's already in, budget (default £20, editable), shop, and recent meals.
- Suggest one basket and up to two alternatives, each with price, protein, what's for now and what's for later. One tap adds a purchase to "What I have in".
- Optional screenshot of the shop's current page, to limit suggestions to what's available.
- A short weekly shop that fills the gaps quick orders leave.

**How it should decide:** code filters by diet and budget and adds up the totals; Claude chooses combinations and explains them. Mostly familiar items plus one new one, avoiding recent repeats.

**Watch for:** there's no known public Deliveroo API for this, so don't scrape. Without a screenshot, label prices and availability as estimates. Vegetarian here includes eggs and dairy; check the current prompt wording in `functions/src/diet.ts`, including gelatine and rennet, with the owner.

**Done when:** diet and budget limits are enforced in tested code, not just requested in the prompt.
