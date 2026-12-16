import { MAX_ITEM_CHARS, MAX_PANTRY_ITEMS } from "./constants";

export type PantryItem = { name: string; key: string };

/** Words that end in "s" but are not plurals. */
const NOT_PLURAL = new Set(["hummus", "swiss", "asparagus", "couscous", "molasses", "peas", "oats", "lentils", "greens"]);

/** Lower-cased singular form of one word: "tomatoes" -> "tomato", "chillies" -> "chilli", "eggs" -> "egg". */
export function singular(word: string): string {
  if (word.length <= 3 || NOT_PLURAL.has(word) || word.endsWith("ss") || word.endsWith("us")) return word;
  if (word.endsWith("ies")) return `${word.slice(0, -3)}i`;
  if (word.endsWith("oes")) return word.slice(0, -2);
  if (word.endsWith("s")) return word.slice(0, -1);
  return word;
}

/**
 * Cleans one pantry entry. Line breaks and quote marks become spaces, so an
 * item can never reshape the prompt it is placed in.
 * @returns the display name and the dedupe key, or null when empty or over 40 characters.
 */
export function normalizeItem(raw: string): PantryItem | null {
  const name = raw.replace(/["`\r\n\t]+/g, " ").replace(/\s+/g, " ").trim();
  if (!name || name.length > MAX_ITEM_CHARS) return null;
  const key = name.toLowerCase().split(" ").map(singular).join(" ");
  return { name, key };
}

/** Splits "onion, tomato; paneer" (commas, semicolons, new lines) into clean, de-duplicated items. */
export function splitChips(text: string): PantryItem[] {
  const out: PantryItem[] = [];
  for (const part of text.split(/[,;\n]/)) {
    const item = normalizeItem(part);
    if (item && !out.some((x) => x.key === item.key)) out.push(item);
  }
  return out;
}

/** Adds items not already in the pantry, keeping at most 40. */
export function mergePantry(pantry: PantryItem[], incoming: PantryItem[]): PantryItem[] {
  const out = [...pantry];
  for (const item of incoming) {
    if (out.length >= MAX_PANTRY_ITEMS) break;
    if (!out.some((x) => x.key === item.key)) out.push(item);
  }
  return out;
}
