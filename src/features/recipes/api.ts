import { supabase } from "@/lib/supabase/client";
import type { PantryItem } from "./pantry";
import type { Recipe, RecipeAsk, RecipeOption, RecipePrefs } from "./types";

export type StoredPantryItem = PantryItem & { id: string };
export type StoredPrefs = RecipePrefs & { cookTrackableId: string | null };
export type SavedRecipe = {
  id: string;
  recipe: Recipe;
  rating: -1 | 0 | 1;
  cookedCount: number;
  lastCookedOn: string | null;
  createdAt: string;
};

async function userId(): Promise<string> {
  const { data, error } = await supabase.auth.getUser();
  if (error) throw error;
  return data.user!.id;
}

/** The caller's pantry, oldest first (RLS-scoped to own rows). */
export async function fetchPantry(): Promise<StoredPantryItem[]> {
  const { data, error } = await supabase.from("pantry_items").select("id, name, name_key").order("created_at");
  if (error) throw error;
  return ((data as Record<string, unknown>[]) ?? []).map((r) => ({ id: r.id as string, name: r.name as string, key: r.name_key as string }));
}

/** Adds items; ones already in the pantry (same key) are left as they are. */
export async function addPantryItems(items: PantryItem[]): Promise<void> {
  if (!items.length) return;
  const uid = await userId();
  const { error } = await supabase
    .from("pantry_items")
    .upsert(items.map((i) => ({ user_id: uid, name: i.name, name_key: i.key })), { onConflict: "user_id,name_key", ignoreDuplicates: true });
  if (error) throw error;
}

export async function removePantryItem(id: string): Promise<void> {
  const { error } = await supabase.from("pantry_items").delete().eq("id", id);
  if (error) throw error;
}

/** Diet, spice and servings, or null before the first-run question has been answered. */
export async function fetchPrefs(): Promise<StoredPrefs | null> {
  const { data, error } = await supabase.from("recipe_prefs").select("diet, spice, servings, cook_trackable_id").maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const r = data as Record<string, unknown>;
  return {
    diet: r.diet as RecipePrefs["diet"],
    spice: r.spice as RecipePrefs["spice"],
    servings: r.servings as number,
    cookTrackableId: (r.cook_trackable_id as string | null) ?? null,
  };
}

export async function savePrefs(prefs: StoredPrefs): Promise<void> {
  const uid = await userId();
  const { error } = await supabase.from("recipe_prefs").upsert({
    user_id: uid,
    diet: prefs.diet,
    spice: prefs.spice,
    servings: prefs.servings,
    cook_trackable_id: prefs.cookTrackableId,
    updated_at: new Date().toISOString(),
  });
  if (error) throw error;
}

/** Saved recipes, newest first. */
export async function fetchSavedRecipes(): Promise<SavedRecipe[]> {
  const { data, error } = await supabase
    .from("recipes")
    .select("id, body, rating, cooked_count, last_cooked_on, created_at")
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw error;
  return ((data as Record<string, unknown>[]) ?? []).map((r) => ({
    id: r.id as string,
    recipe: r.body as Recipe,
    rating: r.rating as -1 | 0 | 1,
    cookedCount: r.cooked_count as number,
    lastCookedOn: (r.last_cooked_on as string | null) ?? null,
    createdAt: r.created_at as string,
  }));
}

export async function rateRecipe(id: string, rating: -1 | 0 | 1): Promise<void> {
  const { error } = await supabase.from("recipes").update({ rating }).eq("id", id);
  if (error) throw error;
}

export async function markCooked(id: string, cookedCount: number, today: string): Promise<void> {
  const { error } = await supabase.from("recipes").update({ cooked_count: cookedCount + 1, last_cooked_on: today }).eq("id", id);
  if (error) throw error;
}

/** A failed recipe request; `status` is the function's status or "network". Copy lives in cooked.ts. */
export class RecipeRequestError extends Error {
  constructor(public status: string) {
    super(status);
  }
}

async function callRecipe(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { data, error } = await supabase.functions.invoke("recipe", { body });
  if (!error) return data as Record<string, unknown>;
  const context = (error as { context?: unknown }).context;
  if (context instanceof Response) {
    const payload = (await context.json().catch(() => ({}))) as { status?: string };
    throw new RecipeRequestError(payload.status ?? `http_${context.status}`);
  }
  throw new RecipeRequestError("network");
}

/** Three short options for the pantry, cuisine and time cap. Costs one of today's calls. */
export async function askOptions(ask: RecipeAsk): Promise<RecipeOption[]> {
  const data = await callRecipe({ mode: "options", ...ask });
  return data.options as RecipeOption[];
}

/** The full recipe for a picked option, saved server-side. Costs one of today's calls. */
export async function askRecipe(ask: RecipeAsk, pick: string): Promise<{ id: string; recipe: Recipe }> {
  const data = await callRecipe({ mode: "full", pick, ...ask });
  return { id: data.id as string, recipe: data.recipe as Recipe };
}
