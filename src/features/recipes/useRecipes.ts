import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  addPantryItems, askOptions, askRecipe, fetchGroceryInbox, fetchPantry, fetchPrefs, fetchSavedRecipes, forgetGrocery,
  markCooked, markRanOut, rateRecipe, saveGrocery, savePrefs, sortGroceryLine, updateGrocery,
  type GroceryLine, type StoredPrefs,
} from "./api";
import type { Grocery, GroceryUnit } from "./groceries";
import type { PantryItem } from "./pantry";
import type { RecipeAsk } from "./types";

const PANTRY_KEY = ["pantry"];
const ZEPTO_KEY = ["groceryInbox"];
const PREFS_KEY = ["recipePrefs"];
const SAVED_KEY = ["savedRecipes"];

export function usePantryQuery() {
  return useQuery({ queryKey: PANTRY_KEY, queryFn: fetchPantry });
}

export function useAddPantryItems() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (items: PantryItem[]) => addPantryItems(items),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: PANTRY_KEY });
    },
  });
}

/**
 * Edits one cached grocery right away, so − and + feel instant; the refetch
 * after the server call settles it. On error the refetch puts it back.
 */
function usePatchGrocery<V>(fn: (v: V) => Promise<void>, patch: (v: V) => { id: string; change: Partial<Grocery> }) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onMutate: (v: V) => {
      const { id, change } = patch(v);
      qc.setQueryData<Grocery[]>(PANTRY_KEY, (old) => old?.map((g) => (g.id === id ? { ...g, ...change } : g)));
    },
    onSettled: () => qc.invalidateQueries({ queryKey: PANTRY_KEY }),
  });
}

/** Ran out: the item stays remembered. */
export function useRemovePantryItem() {
  return usePatchGrocery((id: string) => markRanOut(id), (id) => ({ id, change: { inStock: false, quantity: null } }));
}

export function useUpdateGrocery() {
  return usePatchGrocery(
    ({ id, quantity, unit }: { id: string; quantity: number | null; unit: GroceryUnit | null }) => updateGrocery(id, { quantity, unit }),
    ({ id, quantity, unit }) => ({ id, change: { quantity, unit, inStock: true } }),
  );
}

export function useSaveGrocery() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (g: { name: string; quantity: number | null; unit: GroceryUnit | null }) => saveGrocery(g),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: PANTRY_KEY });
    },
  });
}

export function useGroceryInboxQuery() {
  return useQuery({ queryKey: ZEPTO_KEY, queryFn: fetchGroceryInbox });
}

/** Sorts Zepto lines one after another (so lines of one grocery add up), then refreshes both lists. */
export function useSortGroceryLines() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (items: { line: GroceryLine; choice: { itemName: string } | { notFood: true } }[]) => {
      for (const i of items) await sortGroceryLine(i.line, i.choice);
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ZEPTO_KEY });
      qc.invalidateQueries({ queryKey: PANTRY_KEY });
    },
  });
}

export function useForgetGrocery() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (id: string) => forgetGrocery(id), onSuccess: () => {
      void qc.invalidateQueries({ queryKey: PANTRY_KEY });
    } });
}

export function useRecipePrefsQuery() {
  return useQuery({ queryKey: PREFS_KEY, queryFn: fetchPrefs });
}

export function useSaveRecipePrefs() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (prefs: StoredPrefs) => savePrefs(prefs),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: PREFS_KEY });
    },
  });
}

export function useSavedRecipesQuery() {
  return useQuery({ queryKey: SAVED_KEY, queryFn: fetchSavedRecipes });
}

export function useAskOptions() {
  return useMutation({ mutationFn: (ask: RecipeAsk) => askOptions(ask) });
}

export function useAskRecipe() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ ask, pick }: { ask: RecipeAsk; pick: string }) => askRecipe(ask, pick),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: SAVED_KEY });
    },
  });
}

export function useRateRecipe() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, rating }: { id: string; rating: -1 | 0 | 1 }) => rateRecipe(id, rating),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: SAVED_KEY });
    },
  });
}

export function useMarkCooked() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, cookedCount, today }: { id: string; cookedCount: number; today: string }) => markCooked(id, cookedCount, today),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: SAVED_KEY });
    },
  });
}
