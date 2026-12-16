/**
 * The recipe Edge Function's logic, as a pure function with its dependencies
 * injected: the daily-cap counter, the model and the store. Runs unchanged in
 * Deno (bundled by scripts/sync-edge-shared.ts) and in Vitest.
 *
 * Contract: input is validated before any call is spent; the model's answer
 * is validated before anything is saved or returned; only whitelisted fields
 * ever leave the function.
 */
import { CUISINE_IDS } from "./cuisines";
import { MAX_PANTRY_ITEMS, MAX_SERVINGS, TIME_CAPS } from "./constants";
import { ModelBusyError } from "./gemini";
import { normalizeItem } from "./pantry";
import { validAmount } from "./groceries";
import { buildOptionsPrompt, buildRecipePrompt } from "./prompt";
import type { CuisineId, Recipe, RecipeAsk, RecipeModel, TimeCap } from "./types";
import { validateOptions, validateRecipe } from "./validate";

export type RecipeDeps = {
  /** Counts one call against today's cap. False when the cap is reached. */
  takeCall(userId: string): Promise<boolean>;
  model: RecipeModel;
  /** Saves a validated full recipe for the user, returning its id. */
  saveRecipe(userId: string, recipe: Recipe): Promise<string>;
};

export type RecipeStatus = "ok" | "bad_request" | "daily_cap" | "busy" | "bad_answer" | "model_error";
export type RecipeResponse = { httpStatus: number; payload: { status: RecipeStatus; [k: string]: unknown } };

const reply = (httpStatus: number, status: RecipeStatus, extra: Record<string, unknown> = {}): RecipeResponse => ({
  httpStatus,
  payload: { status, ...extra },
});

type Parsed = { mode: "options" } | { mode: "full"; pick: string };

/** Validates the request body. Returns null when anything is off. */
function readBody(body: unknown): { ask: RecipeAsk; req: Parsed } | null {
  if (typeof body !== "object" || body === null) return null;
  const b = body as Record<string, unknown>;
  if (b.mode !== "options" && b.mode !== "full") return null;
  if (!Array.isArray(b.pantry) || b.pantry.length === 0 || b.pantry.length > MAX_PANTRY_ITEMS) return null;
  // Each item is a plain name (older apps) or { name, amount? } from Groceries.
  const pantry: string[] = [];
  const amounts: Record<string, string> = {};
  for (const p of b.pantry) {
    const raw = typeof p === "string" ? p : typeof p === "object" && p !== null ? (p as Record<string, unknown>).name : null;
    const item = typeof raw === "string" ? normalizeItem(raw) : null;
    if (!item) return null;
    const amount = typeof p === "object" && p !== null ? (p as Record<string, unknown>).amount : undefined;
    if (amount !== undefined) {
      if (typeof amount !== "string" || !validAmount(amount)) return null;
      amounts[item.name] = amount;
    }
    pantry.push(item.name);
  }
  if (!CUISINE_IDS.includes(b.cuisine as CuisineId)) return null;
  if (!(TIME_CAPS as readonly number[]).includes(b.minutes as number)) return null;
  const prefs = (b.prefs ?? {}) as Record<string, unknown>;
  if (!["veg", "egg", "nonveg"].includes(prefs.diet as string)) return null;
  if (!["mild", "medium", "hot"].includes(prefs.spice as string)) return null;
  const servings = prefs.servings;
  if (typeof servings !== "number" || !Number.isInteger(servings) || servings < 1 || servings > MAX_SERVINGS) return null;

  const ask: RecipeAsk = {
    pantry,
    ...(Object.keys(amounts).length ? { amounts } : {}),
    cuisine: b.cuisine as CuisineId,
    minutes: b.minutes as TimeCap,
    prefs: { diet: prefs.diet as RecipeAsk["prefs"]["diet"], spice: prefs.spice as RecipeAsk["prefs"]["spice"], servings },
  };
  if (b.mode === "options") return { ask, req: { mode: "options" } };
  const pick = typeof b.pick === "string" ? b.pick.replace(/\s+/g, " ").trim() : "";
  if (!pick || pick.length > 80) return null;
  return { ask, req: { mode: "full", pick } };
}

/** Asks the model, validating each answer. One retry when an answer breaks the rules. */
async function ask<T>(
  model: RecipeModel,
  prompt: Parameters<RecipeModel["generate"]>[0],
  check: (raw: unknown) => ({ ok: true } & T) | { ok: false; reason: string },
): Promise<({ ok: true } & T) | { ok: false; status: RecipeStatus }> {
  for (let attempt = 0; attempt < 2; attempt++) {
    let raw: unknown;
    try {
      raw = await model.generate(prompt);
    } catch (e) {
      // The reply stays a bare status; the reason goes to the function log so a
      // wrong model name or a quota problem can be told apart. Never holds the key.
      console.warn("recipe model:", (e as Error).message);
      return { ok: false, status: e instanceof ModelBusyError ? "busy" : "model_error" };
    }
    const result = check(raw);
    if (result.ok) return result;
  }
  return { ok: false, status: "bad_answer" };
}

const FAILURE_HTTP: Record<string, number> = { busy: 503, model_error: 502, bad_answer: 502 };

/** Handles one recipe request for a signed-in user. */
export async function handleRecipe(req: { userId: string; body: unknown }, deps: RecipeDeps): Promise<RecipeResponse> {
  const parsed = readBody(req.body);
  if (!parsed) return reply(400, "bad_request");
  if (!(await deps.takeCall(req.userId))) return reply(429, "daily_cap");

  if (parsed.req.mode === "options") {
    const result = await ask(deps.model, buildOptionsPrompt(parsed.ask), (raw) => validateOptions(raw, parsed.ask));
    if (!result.ok) return reply(FAILURE_HTTP[result.status], result.status);
    return reply(200, "ok", { options: result.options });
  }

  const result = await ask(deps.model, buildRecipePrompt(parsed.ask, parsed.req.pick), (raw) => validateRecipe(raw, parsed.ask));
  if (!result.ok) return reply(FAILURE_HTTP[result.status], result.status);
  const id = await deps.saveRecipe(req.userId, result.recipe);
  return reply(200, "ok", { id, recipe: result.recipe });
}
