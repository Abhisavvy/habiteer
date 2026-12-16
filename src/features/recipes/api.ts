import { supabase } from "@/lib/supabase/client";
import { normalizeItem, type PantryItem } from "./pantry";
import { addAmounts, type Grocery, type GroceryUnit } from "./groceries";
import { productKey } from "./zepto";
import type { Recipe, RecipeAsk, RecipeOption, RecipePrefs } from "./types";

export type StoredPantryItem = Grocery;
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

/** Every grocery the caller has logged, in stock or not, by name (RLS-scoped to own rows). */
export async function fetchPantry(): Promise<Grocery[]> {
  const { data, error } = await supabase
    .from("pantry_items")
    .select("id, name, name_key, quantity, unit, in_stock, last_seen_at")
    .order("name");
  if (error) throw error;
  return ((data as Record<string, unknown>[]) ?? []).map((r) => ({
    id: r.id as string,
    name: r.name as string,
    key: r.name_key as string,
    quantity: r.quantity === null || r.quantity === undefined ? null : Number(r.quantity),
    unit: (r.unit as GroceryUnit | null) ?? null,
    inStock: r.in_stock as boolean,
    lastSeenAt: (r.last_seen_at as string | null) ?? "",
  }));
}

/** Puts items in stock by name, keeping any amount and unit already remembered. */
export async function addPantryItems(items: PantryItem[]): Promise<void> {
  if (!items.length) return;
  const uid = await userId();
  const now = new Date().toISOString();
  const { error } = await supabase
    .from("pantry_items")
    .upsert(items.map((i) => ({ user_id: uid, name: i.name, name_key: i.key, in_stock: true, last_seen_at: now })), {
      onConflict: "user_id,name_key",
    });
  if (error) throw error;
}

/** Logs a grocery: new, or a remembered one back in stock with this amount. */
export async function saveGrocery(g: { name: string; quantity: number | null; unit: GroceryUnit | null }): Promise<void> {
  const item = normalizeItem(g.name);
  if (!item) throw new Error("Give it a name of up to 40 characters.");
  const uid = await userId();
  const { error } = await supabase.from("pantry_items").upsert(
    { user_id: uid, name: item.name, name_key: item.key, quantity: g.quantity, unit: g.unit, in_stock: true, last_seen_at: new Date().toISOString() },
    { onConflict: "user_id,name_key" },
  );
  if (error) throw error;
}

/** A new amount for an item in stock. */
export async function updateGrocery(id: string, a: { quantity: number | null; unit: GroceryUnit | null }): Promise<void> {
  const { error } = await supabase.from("pantry_items").update({ quantity: a.quantity, unit: a.unit, in_stock: true }).eq("id", id);
  if (error) throw error;
}

/** Ran out: keeps the item and its unit for one-tap restocking. */
export async function markRanOut(id: string): Promise<void> {
  const { error } = await supabase.from("pantry_items").update({ in_stock: false, quantity: null }).eq("id", id);
  if (error) throw error;
}

/** A Zepto order line waiting to be sorted (PLAN-groceries.md, G2). */
export type GroceryLine = {
  id: string;
  product: string;
  pack: string;
  units: number;
  quantity: number | null;
  unit: GroceryUnit | null;
  orderedOn: string;
};

/** Zepto lines no rule covered yet, newest order first. */
export async function fetchGroceryInbox(): Promise<GroceryLine[]> {
  const { data, error } = await supabase
    .from("grocery_lines")
    .select("id, product, pack, units, quantity, unit, ordered_on")
    .eq("status", "inbox")
    .order("ordered_on", { ascending: false })
    .order("line_no");
  if (error) throw error;
  return ((data as Record<string, unknown>[]) ?? []).map((r) => ({
    id: r.id as string,
    product: r.product as string,
    pack: r.pack as string,
    units: r.units as number,
    quantity: r.quantity === null || r.quantity === undefined ? null : Number(r.quantity),
    unit: (r.unit as GroceryUnit | null) ?? null,
    orderedOn: r.ordered_on as string,
  }));
}

/**
 * Sorts one Zepto line and remembers the product, so the next order files it
 * on its own. Food adds the line's amount to that grocery and puts it in
 * stock; not food skips it for good.
 */
export async function sortGroceryLine(line: GroceryLine, choice: { itemName: string } | { notFood: true }): Promise<void> {
  const uid = await userId();
  const key = productKey(line.product);
  if ("notFood" in choice) {
    const r = await supabase.from("grocery_rules").upsert({ user_id: uid, product_key: key, item_name: null, not_food: true }, { onConflict: "user_id,product_key" });
    if (r.error) throw r.error;
    const l = await supabase.from("grocery_lines").update({ status: "not_food", item_name: null }).eq("id", line.id);
    if (l.error) throw l.error;
    return;
  }
  const item = normalizeItem(choice.itemName);
  if (!item) throw new Error("Give it a name of up to 40 characters.");
  // Read the stock fresh, so sorting several lines of one grocery in a row adds them all.
  const cur = await supabase.from("pantry_items").select("quantity, unit, in_stock").eq("name_key", item.key).maybeSingle();
  if (cur.error) throw cur.error;
  const c = cur.data as { quantity: number | null; unit: GroceryUnit | null; in_stock: boolean } | null;
  const stock = c?.in_stock ? { quantity: c.quantity === null ? null : Number(c.quantity), unit: c.unit } : { quantity: null, unit: null };
  const next = addAmounts(stock, { quantity: line.quantity, unit: line.unit });
  const p = await supabase.from("pantry_items").upsert(
    { user_id: uid, name: item.name, name_key: item.key, source: "order", quantity: next.quantity, unit: next.unit, in_stock: true, last_seen_at: new Date().toISOString() },
    { onConflict: "user_id,name_key" },
  );
  if (p.error) throw p.error;
  const r = await supabase.from("grocery_rules").upsert({ user_id: uid, product_key: key, item_name: item.name, not_food: false }, { onConflict: "user_id,product_key" });
  if (r.error) throw r.error;
  const l = await supabase.from("grocery_lines").update({ status: "added", item_name: item.name }).eq("id", line.id);
  if (l.error) throw l.error;
}

/** Forgets an item entirely. */
export async function forgetGrocery(id: string): Promise<void> {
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

/** The request body: an item with an amount goes as { name, amount }, the rest as plain names. */
const askBody = ({ amounts, pantry, ...rest }: RecipeAsk) => ({
  ...rest,
  pantry: pantry.map((name) => (amounts?.[name] ? { name, amount: amounts[name] } : name)),
});

/** Three short options for the pantry, cuisine and time cap. Costs one of today's calls. */
export async function askOptions(ask: RecipeAsk): Promise<RecipeOption[]> {
  const data = await callRecipe({ mode: "options", ...askBody(ask) });
  return data.options as RecipeOption[];
}

/** The full recipe for a picked option, saved server-side. Costs one of today's calls. */
export async function askRecipe(ask: RecipeAsk, pick: string): Promise<{ id: string; recipe: Recipe }> {
  const data = await callRecipe({ mode: "full", pick, ...askBody(ask) });
  return { id: data.id as string, recipe: data.recipe as Recipe };
}
