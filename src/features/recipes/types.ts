/**
 * Shapes shared by the recipe screen, the Edge Function and the tests.
 * Zero dependencies: the Edge Function bundles this folder.
 */

export type Diet = "veg" | "egg" | "nonveg";
export type Spice = "mild" | "medium" | "hot";
export type CuisineId =
  | "north_indian" | "south_indian" | "bengali" | "indo_chinese"
  | "italian" | "mexican" | "thai" | "continental" | "surprise";
export type TimeCap = 15 | 30 | 45;

export type RecipePrefs = { diet: Diet; spice: Spice; servings: number };

/**
 * What the person asked for: their pantry, a cuisine, a time cap and their
 * settings. `amounts` maps a pantry name to what's in stock ("200 g"), for
 * the items that have one; every amount passed validAmount().
 */
export type RecipeAsk = {
  pantry: string[];
  cuisine: CuisineId;
  minutes: TimeCap;
  prefs: RecipePrefs;
  amounts?: Record<string, string>;
};

/** One of the three short options shown before a full recipe is fetched. */
export type RecipeOption = {
  title: string;
  cuisine: string;
  minutes: number;
  uses: string[];
  missing: string[];
  blurb: string;
};

/** A validated full recipe. `null` means "none" (the model sends 0 or ""). */
export type Recipe = {
  title: string;
  cuisine: string;
  minutes: number;
  servings: number;
  diet: Diet;
  uses: { item: string; qty: string }[];
  staples: string[];
  missing: { item: string; optional: boolean; swap: string | null }[];
  steps: { text: string; timer_sec: number | null }[];
  safety: string | null;
};

/** What the model receives: rules, the person's data, and the JSON schema its answer must follow. */
export type ModelPrompt = { system: string; user: string; schema: Record<string, unknown> };

/** The model behind recipes. One adapter per provider (see gemini.ts). */
export interface RecipeModel {
  /** Returns the parsed JSON answer. Throws ModelBusyError on a rate limit, ModelError otherwise. */
  generate(prompt: ModelPrompt): Promise<unknown>;
}
