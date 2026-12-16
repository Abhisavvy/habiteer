# PLAN — Recipes from what's in the kitchen (R1)

Status: GO given 2026-12-16. Built and tested; not deployed (needs the Gemini key).
This is a new feature. It is not in the v1 or v2 lists in `PLAN.md` §13, and the owner asked for it.

## 1. Problem

You open the fridge, see five things and order food anyway.
The app should turn "what I have" plus "what I feel like" into a dish you can cook now.
It should take three taps on a normal day, not a typing session.
Cooking at home is where the Body and Money campaigns meet, so a cooked meal should count in the game.

Success metrics:
- Time from opening the screen to seeing options is under 15 seconds.
- At least half of the recipe sessions end in "I cooked it" within a week of use.
- Cook-at-home completions rise week over week in Season 1.

## 2. How it plays

1. Open "What can I cook?" from a card on Home.
2. Your pantry shows as chips. You tap off what ran out and add anything new.
3. Pick a cuisine: North Indian, South Indian, Bengali, Indo-Chinese, Italian, Mexican, Thai, Continental or Surprise me.
4. Pick a time cap: 15, 30 or 45 minutes.
5. You get three short options. Each one shows its name, time, and how many of its ingredients you already have.
6. Tap one to get the full recipe: ingredients, steps, and a timer button on any step that waits.
7. Tap "I cooked it". That completes your "Cook at home" habit through the normal completion path, so XP, coins and streaks behave like any other habit.
8. Rate it with a thumbs up or down. Liked dishes come back in "Cook again".

## 3. Less typing

- The pantry persists. Next time you only tap off what ran out.
- Staples are assumed for each cuisine: salt, oil, water, and the cuisine's basic spices. You never type "turmeric".
- Each ingredient is one chip. Typing "onion, tomato, paneer" makes three chips.
- R2 adds a fridge photo. The model lists what it sees, and you confirm the chips.
- R3 reads Zepto and Blinkit order emails through the same Gmail forwarder that money capture uses, and adds the groceries to the pantry on their own.

## 4. Game hooks

- No new currency and no new payout path. "I cooked it" calls `fn_complete_trackable` on a "Cook at home" habit. The server stays authoritative, and `constants.ts` stays the single source of truth.
- If you have no "Cook at home" habit, the first "I cooked it" offers to create one from a new preset (🍳 Cook at home, medium).
- Season quest template for the Body campaign: "Cook 3 dinners this week". It counts completions of that habit, so it fits the 120-coins-a-week quest budget.
- The Money link comes later. Once P1a data exists, the season recap can show food-delivery spend next to meals cooked. The recap shows it; it pays nothing extra.
- One "I cooked it" per recipe per day. The habit's own daily quota already caps the payout.

## 5. Where recipes come from

Decision: the Gemini API free tier, called from a Supabase Edge Function.
The owner has no Anthropic API key, and the free tier keeps the "$0" line in `PLAN.md` §4.

| Option | Cost | Fit |
| --- | --- | --- |
| Gemini free tier (chosen) | $0, no card | Supports JSON output against a schema. Google may use free-tier prompts and answers to improve its products, and human reviewers may read them. Google has tightened free limits before. |
| Claude Haiku 5.5 | About $0.001 per session, from prepaid credits | Strong schema-following and photo reading. Needs a Console account and credits. |
| TheMealDB | $0 | The free key filters by one ingredient only. Multi-ingredient search is a paid supporter feature. Its Indian coverage is thin. |

Why the free tier is acceptable here: the prompt holds pantry items, cuisine, time and diet. It never holds names, health details or money data.
The provider sits behind one interface (`RecipeModel`). Moving to a paid model later changes one adapter file and one secret.
The model name is a constant (`RECIPE_MODEL`), set from the free models AI Studio lists at deploy time, because Google retires model versions.

The session is built to stay cheap:
- The first call asks for three short options only, about 300 output tokens.
- The full recipe is fetched only for the option you tap, about 1,000 output tokens.

## 6. Data model

| Table | Columns that matter |
| --- | --- |
| `pantry_items` | user_id, name, name_key (lower-cased, singular), source (`manual`/`photo`/`order`), last_seen_at |
| `recipes` | user_id, title, cuisine, minutes, body (jsonb, the validated recipe), rating (-1/0/1), cooked_count, last_cooked_on |
| `recipe_usage` | user_id, day, calls — for the daily cap |
| `recipe_prefs` | user_id, diet (`veg`/`egg`/`nonveg`), spice (`mild`/`medium`/`hot`), servings, cook_trackable_id |

- Settings live in their own `recipe_prefs` table, not on `profiles`, because the `profiles` write policy is level-gated for cosmetics and should stay untouched.
- Every table is personal in R1. A shared household pantry waits for the P1b group lock.
- RLS: owner-only for pantry_items and recipes, with an explicit WITH CHECK on every write policy (the Phase S lesson).
- `recipe_usage` has no client policy. Only the Edge Function writes it.

## 7. Edge Function `recipe`

`POST /functions/v1/recipe` with `{ mode: "options" | "full", pantry, cuisine, minutes, pick? }`.

- JWT verification stays on, because the caller is a signed-in user. This differs from `ingest`.
- Each user gets 30 calls a day. Past that, the answer is 429 and the screen shows "Kitchen's closed for today".
- The function caps input size: at most 40 pantry items, 40 characters each.
- The Gemini key lives only in the function's secrets. The key's project has no billing account, so it cannot run up a bill.
- A free-tier 429 shows "Kitchen's busy, try again in a minute". It never falls back to a paid path.
- The model must answer in JSON against a response schema. The server validates the answer again before it is saved or returned.
- A failed validation is retried once, then returns "Couldn't make that one. Try again." Nothing half-formed reaches the screen.
- The function never logs pantry contents.

## 8. Output contract

```json
{
  "title": "Paneer bhurji",
  "cuisine": "north_indian",
  "minutes": 20,
  "servings": 2,
  "diet": "veg",
  "uses": [{ "item": "paneer", "qty": "200 g" }, { "item": "onion", "qty": "1 medium" }],
  "staples": ["oil", "salt", "turmeric", "red chilli powder"],
  "missing": [{ "item": "green chilli", "optional": true, "swap": "a pinch more red chilli powder" }],
  "steps": [
    { "text": "Heat 1 tbsp oil and fry the onion until soft.", "timer_sec": 240 },
    { "text": "Add the spices and the crumbled paneer, and stir for 3 minutes.", "timer_sec": 180 }
  ],
  "safety": null
}
```

The validator rejects an answer when:
- a required field is missing, or a step timer is under 10 seconds or over 3 hours;
- it needs more than 2 missing ingredients, or a missing ingredient is not optional and has no swap;
- the diet is `veg` and any ingredient matches the meat, fish or egg word list (deterministic, not trusted to the model);
- it uses meat or eggs and `safety` is null.

## 9. Tests (red first)

- Prompt builder: chips dedupe, staples by cuisine, diet and time cap reach the prompt, input caps.
- Validator: every rejection rule above, plus a valid answer passing unchanged.
- Handler: a pure function with the model and store injected. It covers the daily cap, the retry-once path, the size caps and the two modes.
- SQL in PGlite: a stranger reads no pantry or recipe rows, the client cannot write `recipe_usage`, and the daily counter resets.
- "I cooked it": it completes the linked habit and offers the preset when none exists.

## 10. Files

New:
- `src/features/recipes/{types,constants,cuisines,prompt,validate,api,useRecipes}.ts`
- `src/features/recipes/components/{PantryChips,OptionCard,RecipeView,StepTimer}.tsx`
- `src/features/recipes/__tests__/{prompt,validate,handler}.test.ts`
- `src/features/recipes/handler.ts`, `src/features/recipes/edge.ts`
- `app/recipes.tsx`
- `supabase/functions/recipe/index.ts`, `supabase/functions/recipe/deno.json`, `supabase/functions/_shared/recipes.js` (generated)

Changed:
- `src/lib/db/schema.ts`, `src/lib/db/rls.sql`, `src/lib/db/rpc.sql`
- `src/features/trackables/presets.ts` (adds the Cook at home preset)
- `app/(tabs)/index.tsx` (the Home card)
- `scripts/sync-edge-shared.ts`, `scripts/deploy-edge.ts` (a second bundle and function)
- `PROGRESS.md`

## 11. Phases

- **R1 (this plan):** pantry chips, cuisine and time, three options, full recipe with timers, "I cooked it", ratings, Cook again.
- **R2:** fridge photo to chips. On the free tier, photos could be seen by Google's reviewers, so R2 asks once before the first photo is sent.
- **R3:** grocery order emails to the pantry, a shopping list for missing items, and the delivery-spend line in the season recap.

## 12. Needed from the owner

1. GO.
2. A free Gemini API key from Google AI Studio, made with a personal Google account and a project with no billing. It goes in with `npx supabase secrets set GEMINI_API_KEY=...`, never in `.env` or the app.
3. Nothing else: the screen asks diet, spice and servings once, on first open.

## 13. Known limits

- Model recipes can be wrong on quantities or timings. Ratings catch bad dishes, and liked dishes are saved and reused as they are.
- The veg word list catches common words in English and Hindi, not every regional name.
- The prompt goes to Google with each request, and the free tier lets Google use it. It holds pantry items and diet settings only, never names or health details.
- Free-tier limits are set by Google and can drop. The per-user cap of 30 calls a day stays far below today's limits.
