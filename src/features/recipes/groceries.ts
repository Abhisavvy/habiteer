/**
 * Groceries (PLAN-groceries.md): pure maths for amounts and units. The recipe
 * Edge Function bundles validAmount, so this file stays dependency-free
 * apart from constants.
 */
import { GROCERY_UNITS, MAX_GROCERY_QUANTITY, MAX_PANTRY_ITEMS } from "./constants";

export type GroceryUnit = (typeof GROCERY_UNITS)[number];

/** One remembered grocery. Out of stock keeps the row and its last unit, so restocking is one tap. */
export type Grocery = {
  id: string;
  name: string;
  key: string;
  quantity: number | null;
  unit: GroceryUnit | null;
  inStock: boolean;
  lastSeenAt: string;
};

export type Amount = { quantity: number | null; unit: GroceryUnit | null };

const round2 = (x: number) => Math.round(x * 100) / 100;

/** How much one − or + tap moves an amount in this unit. */
export function stepFor(unit: GroceryUnit | null): number {
  switch (unit) {
    case "g":
      return 100;
    case "ml":
      return 250;
    case "kg":
    case "L":
      return 0.5;
    default:
      return 1;
  }
}

/** One − or + tap. Never below zero; zero means the item ran out. */
export function stepAmount(quantity: number | null, unit: GroceryUnit | null, dir: 1 | -1): number {
  return Math.max(0, round2((quantity ?? 0) + dir * stepFor(unit)));
}

const WORDS: Partial<Record<GroceryUnit, [string, string]>> = {
  pcs: ["pc", "pcs"],
  pack: ["pack", "packs"],
  bunch: ["bunch", "bunches"],
};

/** "1 L", "500 g", "1 pc", "2 packs"; "" when there is no amount. */
export function formatAmount(quantity: number | null, unit: GroceryUnit | null): string {
  if (quantity === null) return "";
  const q = String(round2(quantity));
  if (!unit) return q;
  const words = WORDS[unit];
  return `${q} ${words ? words[quantity === 1 ? 0 : 1] : unit}`;
}

const AMOUNT_RE = /^\d{1,5}(\.\d{1,2})?( (g|kg|ml|L|pcs?|dozen|packs?|bunch(es)?))?$/;

/** True for an amount the recipe function may put in a prompt: a number and, optionally, a known unit. Nothing else. */
export function validAmount(text: string): boolean {
  return AMOUNT_RE.test(text);
}

/** A typed amount: positive, at most 2 decimals kept, at most MAX_GROCERY_QUANTITY. Null when it isn't one. */
export function parseQuantity(text: string): number | null {
  const t = text.trim();
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  const q = round2(Number(t));
  return q > 0 && q <= MAX_GROCERY_QUANTITY ? q : null;
}

/** Factor to convert `from` into `to`, when they measure the same thing. */
function factor(from: GroceryUnit, to: GroceryUnit): number | null {
  if (from === to) return 1;
  const pairs: Record<string, number> = { "g>kg": 0.001, "kg>g": 1000, "ml>L": 0.001, "L>ml": 1000 };
  return pairs[`${from}>${to}`] ?? null;
}

/**
 * Restocking on top of what's there. Same unit adds; g↔kg and ml↔L convert
 * into the stock's unit. With no stock amount, or units that don't convert
 * (packs and grams), the new amount replaces the old.
 */
export function addAmounts(stock: Amount, incoming: Amount): Amount {
  if (incoming.quantity === null) return stock.quantity === null ? { quantity: null, unit: incoming.unit ?? stock.unit } : stock;
  if (stock.quantity === null || !stock.unit || !incoming.unit) return incoming;
  const f = factor(incoming.unit, stock.unit);
  if (f === null) return incoming;
  return { quantity: round2(stock.quantity + incoming.quantity * f), unit: stock.unit };
}

/** How a grocery reads in lists: first letter capitalised, the rest as typed ("paneer" → "Paneer"). Stored names don't change. */
export function displayName(name: string): string {
  return name ? name.charAt(0).toUpperCase() + name.slice(1) : name;
}

const newestFirst = (a: Grocery, b: Grocery) => b.lastSeenAt.localeCompare(a.lastSeenAt);

/**
 * Quick picks under the name field. With nothing typed: what ran out, newest
 * first, for one-tap restocking. With text typed: every remembered item, in
 * stock or not, so "m" finds Milk. Name starts come first, then a later word
 * that starts with the text ("Toned milk"), then the text anywhere in the
 * name, which needs two letters so one letter doesn't match half the list.
 */
export function rememberedMatches(query: string, items: Grocery[], limit = 12): Grocery[] {
  const q = query.trim().toLowerCase();
  if (!q) return items.filter((i) => !i.inStock).sort(newestFirst).slice(0, limit);
  const all = [...items].sort(newestFirst);
  const name = (i: Grocery) => i.name.toLowerCase();
  const starts = all.filter((i) => name(i).startsWith(q) || i.key.startsWith(q));
  const wordStarts = all.filter((i) => !starts.includes(i) && name(i).split(/[^a-z0-9]+/).some((w) => w.startsWith(q)));
  const contains =
    q.length < 2 ? [] : all.filter((i) => !starts.includes(i) && !wordStarts.includes(i) && (name(i).includes(q) || i.key.includes(q)));
  return [...starts, ...wordStarts, ...contains].slice(0, limit);
}

/** What Cook sends to the recipe function: in-stock items, newest first, with amounts where known. */
export function toRecipePantry(items: Grocery[]): { name: string; amount?: string }[] {
  return items
    .filter((i) => i.inStock)
    .sort(newestFirst)
    .slice(0, MAX_PANTRY_ITEMS)
    .map((i) => {
      const amount = formatAmount(i.quantity, i.unit);
      return amount ? { name: i.name, amount } : { name: i.name };
    });
}
