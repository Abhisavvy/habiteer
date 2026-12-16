/** Recipe tuning. The Edge Function bundles this file, so it stays dependency-free. */

/** Model calls per person per day (IST). Keeps far below the free tier and caps any bill. */
export const RECIPE_DAILY_CAP = 30;
export const MAX_PANTRY_ITEMS = 40;
export const MAX_ITEM_CHARS = 40;
export const TIME_CAPS = [15, 30, 45] as const;
export const OPTIONS_COUNT = 3;
/** Ingredients a recipe may need that the pantry lacks; each must be optional or have a swap. */
export const MAX_MISSING = 2;
export const MIN_TIMER_SEC = 10;
export const MAX_TIMER_SEC = 3 * 3600;
export const MAX_STEPS = 20;
export const MAX_SERVINGS = 8;

/** Grocery units (PLAN-groceries.md). rls.sql's pantry_items_unit_valid mirrors this list; a test checks. */
export const GROCERY_UNITS = ["g", "kg", "ml", "L", "pcs", "dozen", "pack", "bunch"] as const;
/** Largest amount one grocery row can hold, in its own unit. */
export const MAX_GROCERY_QUANTITY = 99999;
