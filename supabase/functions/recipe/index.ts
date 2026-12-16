/**
 * recipe Edge Function: turns a pantry, a cuisine and a time cap into recipe
 * options and full recipes. Logic lives in src/features/recipes (bundled into
 * ../_shared/recipes.js by `npm run edge:sync`); this file only wires Deno,
 * Supabase and Gemini to it.
 *
 * JWT verification stays ON: the caller is a signed-in app user. Secrets:
 * GEMINI_API_KEY and RECIPE_MODEL (set with `npx supabase secrets set`).
 * Without them the function answers 503 not_configured. Logs carry error
 * messages only, never pantry contents.
 */
import { createClient } from "npm:@supabase/supabase-js@2";
import { geminiModel, handleRecipe, RECIPE_DAILY_CAP } from "../_shared/recipes.js";

const MAX_BODY_BYTES = 16_384;

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY") ?? "";
const RECIPE_MODEL = Deno.env.get("RECIPE_MODEL") ?? "";
/** Local smoke tests only. Unset in production, so the real Gemini address is used. */
const GEMINI_BASE_URL = Deno.env.get("GEMINI_BASE_URL") || undefined;

function json(status: number, payload: unknown): Response {
  return new Response(JSON.stringify(payload), { status, headers: { "content-type": "application/json" } });
}

/** Reads the body as text, refusing more than `max` bytes while streaming. */
async function readCapped(req: Request, max: number): Promise<string | null> {
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder().decode(all);
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { status: "method_not_allowed" });
  if (!GEMINI_API_KEY || !RECIPE_MODEL) return json(503, { status: "not_configured" });

  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: auth, error: authError } = await admin.auth.getUser(jwt);
  if (authError || !auth.user) return json(401, { status: "unauthorized" });

  const text = await readCapped(req, MAX_BODY_BYTES);
  if (text === null) return json(413, { status: "too_large" });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json(400, { status: "bad_request" });
  }

  try {
    const res = await handleRecipe(
      { userId: auth.user.id, body },
      {
        async takeCall(userId: string) {
          const { data, error } = await admin.rpc("fn_recipe_take_call", { p_user: userId, p_limit: RECIPE_DAILY_CAP });
          if (error) throw new Error(`fn_recipe_take_call: ${error.message}`);
          return data === true;
        },
        model: geminiModel((url: string, init: RequestInit) => fetch(url, init), GEMINI_API_KEY, RECIPE_MODEL, GEMINI_BASE_URL),
        async saveRecipe(userId: string, recipe: { title: string; cuisine: string; minutes: number }) {
          const { data, error } = await admin
            .from("recipes")
            .insert({ user_id: userId, title: recipe.title, cuisine: recipe.cuisine, minutes: recipe.minutes, body: recipe })
            .select("id")
            .single();
          if (error) throw new Error(`recipes insert: ${error.message}`);
          return data.id as string;
        },
      },
    );
    return json(res.httpStatus, res.payload);
  } catch (err) {
    console.error("recipe failed:", (err as Error).message);
    return json(500, { status: "error" });
  }
});
