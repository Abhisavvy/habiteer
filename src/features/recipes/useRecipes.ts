import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  addPantryItems, askOptions, askRecipe, fetchPantry, fetchPrefs, fetchSavedRecipes,
  markCooked, rateRecipe, removePantryItem, savePrefs, type StoredPrefs,
} from "./api";
import type { PantryItem } from "./pantry";
import type { RecipeAsk } from "./types";

const PANTRY_KEY = ["pantry"];
const PREFS_KEY = ["recipePrefs"];
const SAVED_KEY = ["savedRecipes"];

export function usePantryQuery() {
  return useQuery({ queryKey: PANTRY_KEY, queryFn: fetchPantry });
}

export function useAddPantryItems() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (items: PantryItem[]) => addPantryItems(items),
    onSuccess: () => qc.invalidateQueries({ queryKey: PANTRY_KEY }),
  });
}

export function useRemovePantryItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => removePantryItem(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: PANTRY_KEY }),
  });
}

export function useRecipePrefsQuery() {
  return useQuery({ queryKey: PREFS_KEY, queryFn: fetchPrefs });
}

export function useSaveRecipePrefs() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (prefs: StoredPrefs) => savePrefs(prefs),
    onSuccess: () => qc.invalidateQueries({ queryKey: PREFS_KEY }),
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
    onSuccess: () => qc.invalidateQueries({ queryKey: SAVED_KEY }),
  });
}

export function useRateRecipe() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, rating }: { id: string; rating: -1 | 0 | 1 }) => rateRecipe(id, rating),
    onSuccess: () => qc.invalidateQueries({ queryKey: SAVED_KEY }),
  });
}

export function useMarkCooked() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, cookedCount, today }: { id: string; cookedCount: number; today: string }) => markCooked(id, cookedCount, today),
    onSuccess: () => qc.invalidateQueries({ queryKey: SAVED_KEY }),
  });
}
