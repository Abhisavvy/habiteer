/**
 * Zepto orders (PLAN-groceries.md, G2). Reads the text of a zepto.com order
 * page into lines with amounts, and suggests which grocery each product is.
 * Pure; the importer script and the app share it.
 */
import type { Amount, GroceryUnit } from "./groceries";
import { singular } from "./pantry";

export type OrderLine = {
  product: string;
  pack: string;
  units: number;
  pricePaise: number;
} & Amount;

export type ZeptoOrder = { orderNo: string; delivered: boolean; lines: OrderLine[] };

const round2 = (x: number) => Math.round(x * 100) / 100;

const UNIT_WORDS: [RegExp, GroceryUnit][] = [
  [/^(g|gm|gms|gram|grams)$/, "g"],
  [/^(kg|kgs|kilo|kilogram|kilograms)$/, "kg"],
  [/^(ml|mls)$/, "ml"],
  [/^(l|ltr|ltrs|litre|litres|liter|liters)$/, "L"],
  [/^(pc|pcs|piece|pieces|nos|n)$/, "pcs"],
  [/^(dozen|dz)$/, "dozen"],
  [/^(bunch|bunches)$/, "bunch"],
  [/^(pack|packs|pkt|packet|packets)$/, "pack"],
];

function unitOf(word: string): GroceryUnit | null {
  const w = word.toLowerCase();
  for (const [re, u] of UNIT_WORDS) if (re.test(w)) return u;
  return null;
}

/** "500 g" → 500 g. Null when the text has no number-and-unit. */
function measure(text: string): Amount | null {
  const m = text.match(/(\d+(?:\.\d+)?)\s*([a-zA-Z]+)/);
  if (!m) return null;
  const unit = unitOf(m[2]);
  return unit ? { quantity: Number(m[1]), unit } : null;
}

/** Big grams and millilitres read better as kg and L. */
function tidy(a: Amount): Amount {
  if (a.quantity === null) return a;
  if (a.unit === "g" && a.quantity >= 1000) return { quantity: round2(a.quantity / 1000), unit: "kg" };
  if (a.unit === "ml" && a.quantity >= 1000) return { quantity: round2(a.quantity / 1000), unit: "L" };
  return { quantity: round2(a.quantity), unit: a.unit };
}

/**
 * A pack size times the units bought, as one amount. A range ("900 g - 1 kg")
 * takes its lower end; "1 pack (70 g)" takes the measure in brackets;
 * "2 x 200 g" multiplies out.
 */
export function parsePack(pack: string, units: number): Amount {
  const p = pack.trim();
  const bracket = p.match(/\(([^)]*)\)/);
  const multi = p.match(/^(\d+)\s*[x×]\s*(.+)$/i);
  let base: Amount | null = null;
  let times = units;
  if (bracket) base = measure(bracket[1]);
  if (!base && multi) {
    base = measure(multi[2]);
    if (base) times *= Number(multi[1]);
  }
  if (!base) base = measure(p.split(/\s+-\s+/)[0]);
  if (!base || base.quantity === null) return { quantity: null, unit: null };
  return tidy({ quantity: base.quantity * times, unit: base.unit });
}

const PRICE_RE = /^₹\s?([\d,]+(?:\.\d{1,2})?)$/;
const UNITS_RE = /^(\d+) units?$/i;

/** The order page's text, from "Order #…" on. Null when it isn't an order page. */
export function parseZeptoOrder(text: string): ZeptoOrder | null {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const head = lines.findIndex((l) => /^Order #\S+$/.test(l));
  if (head < 0) return null;
  const orderNo = lines[head].slice("Order #".length);
  const out: OrderLine[] = [];
  let delivered = false;
  for (let i = head + 1; i < lines.length; i++) {
    if (/^delivered$/i.test(lines[i])) delivered = true;
    const units = lines[i + 2]?.match(UNITS_RE);
    const price = lines[i + 3]?.match(PRICE_RE);
    if (!units || !price || PRICE_RE.test(lines[i]) || UNITS_RE.test(lines[i])) continue;
    const n = Number(units[1]);
    out.push({
      product: lines[i],
      pack: lines[i + 1],
      units: n,
      pricePaise: Math.round(Number(price[1].replace(/,/g, "")) * 100),
      ...parsePack(lines[i + 1], n),
    });
    i += 3;
  }
  return { orderNo, delivered, lines: out };
}

/** A product's rule key: lower case, letters and digits only, single spaces. */
export function productKey(product: string): string {
  return product.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** productKey with every word singular, for matching kitchen words. */
const wordsOf = (text: string) => productKey(text).split(" ").filter(Boolean).map(singular).join(" ");

// Kitchen words, in singular form. A multi-word phrase beats a single word at the same place.
const FOOD = [
  "milk", "curd", "dahi", "yogurt", "paneer", "butter", "ghee", "cheese", "cream", "buttermilk", "lassi",
  "egg", "bread", "bun", "pav", "rice", "basmati", "atta", "flour", "maida", "besan", "suji", "rava", "poha", "oats",
  "sugar", "jaggery", "salt", "oil", "dal", "toor", "moong", "masoor", "urad", "chana", "rajma", "lentils", "chickpea",
  "potato", "onion", "tomato", "garlic", "ginger", "chilli", "coriander", "mint", "lemon", "lime", "cucumber", "carrot",
  "capsicum", "cabbage", "cauliflower", "spinach", "palak", "peas", "greens", "bean", "mushroom", "brinjal", "okra", "bhindi",
  "beetroot", "radish", "pumpkin", "gourd", "ridge gourd", "bottle gourd", "bitter gourd", "corn", "sweet corn", "broccoli", "lettuce", "spring onion", "curry leaf",
  "banana", "apple", "orange", "mango", "grape", "papaya", "pomegranate", "watermelon", "guava", "pear", "kiwi",
  "chicken", "mutton", "fish", "prawn", "egg white",
  "noodle", "pasta", "macaroni", "vermicelli", "cornflake", "muesli",
  "tea", "coffee", "biscuit", "cookie", "jam", "honey", "ketchup", "sauce", "soy sauce", "vinegar", "mayonnaise",
  "peanut butter", "chutney", "pickle", "papad",
  "walnut", "almond", "cashew", "raisin", "peanut", "pistachio", "date", "makhana",
  "turmeric", "cumin", "jeera", "mustard", "pepper", "cardamom", "clove", "cinnamon", "garam masala", "masala",
  "chocolate", "ice cream", "juice", "chip", "namkeen", "tofu", "soya chunk",
  "momo", "nugget", "sausage", "paratha", "roti", "naan", "idli", "dosa", "batter",
];
const NOT_FOOD = [
  "cleaner", "detergent", "soap", "shampoo", "conditioner", "toothpaste", "toothbrush", "deodorant", "perfume",
  "tissue", "napkin", "garbage", "garbage bag", "carry bag", "zip bag", "freezer bag", "foil", "cling film", "zipouch",
  "battery", "bulb",
  "cigarette", "tobacco", "lighter", "cat", "dog", "pet", "drools", "whiskas", "pedigree",
  "diaper", "sanitary", "pad", "razor", "lotion", "sunscreen", "candle", "matchbox", "agarbatti", "harpic", "lizol",
  "phenyl", "mosquito", "repellent", "scrubber", "dishwash", "glove", "mask", "cotton",
];

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Where a phrase sits in a key, as [start, end], or null. Whole words only. */
function find(key: string, phrase: string): [number, number] | null {
  const m = ` ${key} `.indexOf(` ${phrase} `);
  return m < 0 ? null : [m, m + phrase.length];
}

/** The kitchen word that ends last in a key; at the same end, the longer phrase. */
function lastFoodWord(key: string): string | null {
  let best: { phrase: string; end: number } | null = null;
  for (const phrase of FOOD) {
    const at = find(key, phrase);
    if (!at) continue;
    if (!best || at[1] > best.end || (at[1] === best.end && phrase.length > best.phrase.length)) best = { phrase, end: at[1] };
  }
  return best?.phrase ?? null;
}

/**
 * Which grocery a product is. Non-food words anywhere win. Otherwise the
 * name splits at commas, "|", "/", " - " and brackets; the first part with a
 * kitchen word names it, by the word that ends last, since product names end
 * in the noun: "Brand - … Whole Wheat Bread" is bread, and "… Vinegar, With
 * Green Chilli" is vinegar.
 */
export function suggestItem(product: string): { name: string | null; notFood: boolean } {
  if (NOT_FOOD.some((w) => find(wordsOf(product), w))) return { name: null, notFood: true };
  for (const part of product.split(/,|\||\/| - |\(/)) {
    const word = lastFoodWord(wordsOf(part));
    if (word) return { name: capital(word), notFood: false };
  }
  return { name: null, notFood: false };
}

/**
 * What one tap files a Zepto line as: not food, or the suggested grocery,
 * spelled as you already have it when the names match. Null when there is
 * no suggestion and you have to name it.
 */
export function defaultChoice(
  product: string,
  groceries: { name: string; key: string }[],
): { itemName: string } | { notFood: true } | null {
  const s = suggestItem(product);
  if (s.notFood) return { notFood: true };
  if (!s.name) return null;
  const key = s.name.toLowerCase().split(" ").map(singular).join(" ");
  return { itemName: groceries.find((g) => g.key === key)?.name ?? s.name };
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "16 Dec 2026, 12:13 PM" (the order page's "Order Placed at") → "2026-12-16". Null when it isn't one. */
export function parsePlacedOn(text: string): string | null {
  const m = text.trim().match(/^(\d{1,2}) ([A-Za-z]{3})[a-z]* (\d{4})\b/);
  if (!m) return null;
  const month = MONTHS.indexOf(m[2].toLowerCase()) + 1;
  if (!month) return null;
  return `${m[3]}-${String(month).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
}
