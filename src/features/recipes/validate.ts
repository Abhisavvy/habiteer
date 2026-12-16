import { staplesFor } from "./cuisines";
import { MAX_MISSING, MAX_SERVINGS, MAX_STEPS, MAX_TIMER_SEC, MIN_TIMER_SEC, OPTIONS_COUNT } from "./constants";
import { normalizeItem } from "./pantry";
import type { Diet, Recipe, RecipeAsk, RecipeOption } from "./types";

/**
 * Deterministic checks on the model's answer. Nothing the model claims about
 * diet or ingredients is trusted: these lists and rules decide.
 */

const MEAT = new RegExp(
  String.raw`\b(chicken|mutton|lamb|goat|pork|beef|bacon|ham|sausages?|salami|pepperoni|keema|kheema|turkey|duck|meat|` +
    String.raw`gosht|murgh|maans|fish|prawns?|shrimps?|crabs?|lobsters?|squid|tuna|salmon|mackerel|sardines?|anchov(?:y|ies)|` +
    String.raw`oysters?|clams?|mussels?|machli|macher|jhinga|chingri|gelatine?)\b`,
  "i",
);
const EGG = /\b(eggs?|anda|ande|omelette?s?)\b/i;

/** True when the text names meat, fish or seafood. Word-bounded, so "hamburger bun" and "andaaz" pass. */
export function mentionsMeat(text: string): boolean {
  return MEAT.test(text);
}

/** True when the text names eggs. "Eggplant" passes. */
export function mentionsEgg(text: string): boolean {
  return EGG.test(text);
}

/** The diet a set of texts actually needs, whatever the model said. */
function dietOf(texts: string[]): Diet {
  const all = texts.join(" | ");
  if (mentionsMeat(all)) return "nonveg";
  if (mentionsEgg(all)) return "egg";
  return "veg";
}

function dietAllowed(needed: Diet, allowed: Diet): boolean {
  if (allowed === "nonveg") return true;
  if (allowed === "egg") return needed !== "nonveg";
  return needed === "veg";
}

const DIET_REASON: Record<Diet, string> = {
  veg: "not veg: it names meat, fish or egg",
  egg: "not egg-only: it names meat or fish",
  nonveg: "",
};

/** True when an ingredient is in the pantry or is a staple. Loose: "red onion" and "onions" match "onion". */
function have(item: string, ask: RecipeAsk): boolean {
  const k = normalizeItem(item)?.key;
  if (!k) return false;
  const keys = [...ask.pantry, ...staplesFor(ask.cuisine)].map((p) => normalizeItem(p)?.key ?? "");
  return keys.some((p) => p && (k === p || ` ${k} `.includes(` ${p} `) || ` ${p} `.includes(` ${k} `)));
}

const str = (v: unknown, max: number): string | null =>
  typeof v === "string" && v.trim().length > 0 && v.trim().length <= max ? v.trim() : null;
const int = (v: unknown, min: number, max: number): number | null =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null;

export type RecipeCheck = { ok: true; recipe: Recipe } | { ok: false; reason: string };

/** Validates a full recipe against the rules in PLAN-recipes.md §8. Returns only whitelisted fields. */
export function validateRecipe(raw: unknown, ask: RecipeAsk): RecipeCheck {
  const fail = (reason: string): RecipeCheck => ({ ok: false, reason });
  if (typeof raw !== "object" || raw === null) return fail("not an object");
  const r = raw as Record<string, unknown>;

  const title = str(r.title, 80);
  if (!title) return fail("title");
  const minutes = int(r.minutes, 1, ask.minutes);
  if (minutes === null) return fail(`minutes: must be 1 to ${ask.minutes}`);
  const servings = int(r.servings, 1, MAX_SERVINGS) ?? ask.prefs.servings;

  if (!Array.isArray(r.uses) || r.uses.length === 0 || r.uses.length > 30) return fail("uses");
  const uses: Recipe["uses"] = [];
  for (const u of r.uses) {
    const item = str((u as Record<string, unknown>)?.item, 60);
    const qty = str((u as Record<string, unknown>)?.qty, 30) ?? "to taste";
    if (!item) return fail("uses: item");
    uses.push({ item, qty });
  }

  const staples = Array.isArray(r.staples) ? r.staples.map((s) => str(s, 40)).filter((s): s is string => !!s).slice(0, 30) : [];

  if (!Array.isArray(r.missing)) return fail("missing");
  const missing: Recipe["missing"] = [];
  for (const m of r.missing) {
    const o = (m ?? {}) as Record<string, unknown>;
    const item = str(o.item, 60);
    if (!item) return fail("missing: item");
    const swap = str(o.swap, 120);
    const optional = o.optional === true;
    if (!optional && !swap) return fail(`missing: "${item}" is required and has no swap`);
    missing.push({ item, optional, swap });
  }
  // An ingredient listed under "uses" that the pantry does not have is missing too.
  for (const u of uses) {
    if (!have(u.item, ask) && !missing.some((m) => normalizeItem(m.item)?.key === normalizeItem(u.item)?.key)) {
      missing.push({ item: u.item, optional: false, swap: null });
    }
  }
  if (missing.length > MAX_MISSING) return fail(`missing: needs ${missing.length} things you don't have (max ${MAX_MISSING})`);
  if (missing.some((m) => !m.optional && !m.swap)) return fail("missing: an ingredient you don't have, with no swap");

  if (!Array.isArray(r.steps) || r.steps.length === 0 || r.steps.length > MAX_STEPS) return fail("steps");
  const steps: Recipe["steps"] = [];
  for (const s of r.steps) {
    const o = (s ?? {}) as Record<string, unknown>;
    const text = str(o.text, 300);
    if (!text) return fail("steps: text");
    const t = o.timer_sec;
    let timer: number | null = null;
    if (t !== undefined && t !== null && t !== 0) {
      timer = int(t, MIN_TIMER_SEC, MAX_TIMER_SEC);
      if (timer === null) return fail("steps: timer must be 10 seconds to 3 hours");
    }
    steps.push({ text, timer_sec: timer });
  }

  const diet = dietOf([title, ...uses.map((u) => u.item), ...staples, ...missing.map((m) => m.item), ...steps.map((s) => s.text)]);
  if (!dietAllowed(diet, ask.prefs.diet)) return fail(DIET_REASON[ask.prefs.diet]);
  const safety = str(r.safety, 200);
  if (diet !== "veg" && !safety) return fail("safety: a recipe with meat or eggs needs a safety line");

  return {
    ok: true,
    recipe: { title, cuisine: str(r.cuisine, 30) ?? ask.cuisine, minutes, servings, diet, uses, staples, missing, steps, safety },
  };
}

export type OptionsCheck = { ok: true; options: RecipeOption[] } | { ok: false; reason: string };

/** Keeps up to three options that follow the rules; fails only when none do. */
export function validateOptions(raw: unknown, ask: RecipeAsk): OptionsCheck {
  const list = (raw as Record<string, unknown> | null)?.options;
  if (!Array.isArray(list)) return { ok: false, reason: "options" };
  const options: RecipeOption[] = [];
  for (const o of list) {
    if (options.length >= OPTIONS_COUNT) break;
    const x = (o ?? {}) as Record<string, unknown>;
    const title = str(x.title, 80);
    const minutes = int(x.minutes, 1, ask.minutes);
    if (!title || minutes === null) continue;
    const words = (v: unknown) => (Array.isArray(v) ? v.map((s) => str(s, 60)).filter((s): s is string => !!s).slice(0, 20) : []);
    const uses = words(x.uses);
    const missing = words(x.missing);
    for (const u of uses) if (!have(u, ask) && !missing.includes(u)) missing.push(u);
    if (missing.length > MAX_MISSING) continue;
    const blurb = str(x.blurb, 120) ?? "";
    if (!dietAllowed(dietOf([title, blurb, ...uses, ...missing]), ask.prefs.diet)) continue;
    options.push({ title, cuisine: str(x.cuisine, 30) ?? ask.cuisine, minutes, uses, missing, blurb });
  }
  return options.length ? { ok: true, options } : { ok: false, reason: "no option followed the rules" };
}
