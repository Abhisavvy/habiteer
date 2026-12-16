/**
 * CORS for the recipe Edge Function, so the web build can call it.
 *
 * The phone app sends no Origin header and never needs these headers. A
 * browser sends one, and first asks with an OPTIONS preflight. Only origins
 * listed in the WEB_ORIGINS secret get an answer; everything else still needs
 * a signed-in user's JWT, which the function checks on every POST.
 */

/** What supabase-js `functions.invoke` sends, used when a preflight names none. */
const DEFAULT_ALLOWED_HEADERS = "authorization, x-client-info, apikey, content-type, x-region";

/** A header list we are willing to echo back: names, commas and spaces only. */
const HEADER_LIST = /^[A-Za-z0-9-]+(\s*,\s*[A-Za-z0-9-]+)*$/;

/** An exact origin: scheme, host and an optional port. No path, no wildcard. */
const ORIGIN = /^https?:\/\/[A-Za-z0-9.-]+(:\d{1,5})?$/;

/**
 * Parses the WEB_ORIGINS secret, such as "https://site.io, http://localhost:8081",
 * into exact origins. Drops trailing slashes, blanks, duplicates and anything
 * that isn't a bare http(s) origin.
 */
export function parseOrigins(raw: string | undefined): string[] {
  const out: string[] = [];
  for (const part of (raw ?? "").split(",")) {
    const origin = part.trim().replace(/\/$/, "");
    if (ORIGIN.test(origin) && !out.includes(origin)) out.push(origin);
  }
  return out;
}

/**
 * CORS response headers for a request from `origin`. Returns an empty object
 * when the request has no Origin or the origin isn't listed, so the browser
 * blocks the call. `requested` is the preflight's Access-Control-Request-Headers.
 */
export function corsHeaders(
  origin: string | null,
  allowed: readonly string[],
  requested: string | null,
): Record<string, string> {
  if (!origin || !allowed.includes(origin)) return {};
  const headers = requested && HEADER_LIST.test(requested.trim()) ? requested.trim() : DEFAULT_ALLOWED_HEADERS;
  return {
    "Access-Control-Allow-Origin": origin,
    Vary: "Origin",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": headers,
    "Access-Control-Max-Age": "86400",
  };
}

/** Status for an OPTIONS preflight: 204 when CORS headers were granted, 403 when not. */
export function preflightStatus(cors: Record<string, string>): number {
  return cors["Access-Control-Allow-Origin"] ? 204 : 403;
}
