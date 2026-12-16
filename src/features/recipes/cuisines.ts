import type { CuisineId } from "./types";

export type Cuisine = { id: CuisineId; label: string; emoji: string; staples: string[] };

/** Every kitchen has these. The model is told to assume them and never ask for them. */
export const BASE_STAPLES = ["salt", "oil", "water", "sugar"];

export const CUISINES: Cuisine[] = [
  { id: "north_indian", label: "North Indian", emoji: "🍛", staples: ["turmeric", "red chilli powder", "cumin seeds", "coriander powder", "garam masala"] },
  { id: "south_indian", label: "South Indian", emoji: "🥥", staples: ["mustard seeds", "turmeric", "red chilli powder", "dried red chillies"] },
  { id: "bengali", label: "Bengali", emoji: "🐟", staples: ["turmeric", "red chilli powder", "cumin seeds", "mustard oil"] },
  { id: "indo_chinese", label: "Indo-Chinese", emoji: "🥡", staples: ["soy sauce", "vinegar", "black pepper", "cornflour"] },
  { id: "italian", label: "Italian", emoji: "🍝", staples: ["black pepper", "dried oregano", "chilli flakes"] },
  { id: "mexican", label: "Mexican", emoji: "🌮", staples: ["cumin powder", "red chilli powder", "black pepper"] },
  { id: "thai", label: "Thai", emoji: "🍜", staples: ["soy sauce", "black pepper"] },
  { id: "continental", label: "Continental", emoji: "🥘", staples: ["black pepper", "dried mixed herbs"] },
  { id: "surprise", label: "Surprise me", emoji: "🎲", staples: ["turmeric", "red chilli powder", "black pepper"] },
];

export const CUISINE_IDS = CUISINES.map((c) => c.id);

/** Staples assumed for a cuisine, base staples first. */
export function staplesFor(id: CuisineId): string[] {
  const c = CUISINES.find((x) => x.id === id);
  return [...BASE_STAPLES, ...(c?.staples ?? [])];
}

export function cuisineLabel(id: string): string {
  return CUISINES.find((c) => c.id === id)?.label ?? id;
}
