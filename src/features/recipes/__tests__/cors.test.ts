import { describe, expect, it } from "vitest";
import { corsHeaders, parseOrigins, preflightStatus } from "../cors";

const SITE = "https://example.github.io";
const DEV = "http://localhost:8081";

describe("parseOrigins", () => {
  it("reads a comma-separated list and trims it", () => {
    expect(parseOrigins(` ${SITE} ,${DEV}`)).toEqual([SITE, DEV]);
  });

  it("drops a trailing slash, since browsers send origins without one", () => {
    expect(parseOrigins(`${SITE}/`)).toEqual([SITE]);
  });

  it("drops blanks, paths, wildcards and non-http entries", () => {
    expect(parseOrigins(`,${SITE}/habiteer,*,ftp://x.io,example.io,${DEV}`)).toEqual([DEV]);
  });

  it("drops duplicates", () => {
    expect(parseOrigins(`${SITE},${SITE}`)).toEqual([SITE]);
  });

  it("returns nothing when unset", () => {
    expect(parseOrigins(undefined)).toEqual([]);
    expect(parseOrigins("")).toEqual([]);
  });
});

describe("corsHeaders", () => {
  const allowed = [SITE, DEV];

  it("allows a listed origin and echoes it back", () => {
    const h = corsHeaders(SITE, allowed, "authorization, apikey, content-type, x-client-info");
    expect(h["Access-Control-Allow-Origin"]).toBe(SITE);
    expect(h["Vary"]).toBe("Origin");
    expect(h["Access-Control-Allow-Methods"]).toBe("POST, OPTIONS");
    expect(h["Access-Control-Allow-Headers"]).toBe("authorization, apikey, content-type, x-client-info");
  });

  it("falls back to the headers supabase-js sends when none are requested", () => {
    const h = corsHeaders(DEV, allowed, null);
    expect(h["Access-Control-Allow-Headers"]).toBe("authorization, x-client-info, apikey, content-type, x-region");
  });

  it("refuses to echo a header list with odd characters", () => {
    const h = corsHeaders(SITE, allowed, "authorization\r\nset-cookie: x");
    expect(h["Access-Control-Allow-Headers"]).toBe("authorization, x-client-info, apikey, content-type, x-region");
  });

  it("adds nothing for an unlisted origin", () => {
    expect(corsHeaders("https://evil.example", allowed, null)).toEqual({});
  });

  it("adds nothing when there is no Origin, as from the phone app", () => {
    expect(corsHeaders(null, allowed, null)).toEqual({});
  });

  it("matches origins exactly, not by prefix", () => {
    expect(corsHeaders(`${SITE}.evil.example`, allowed, null)).toEqual({});
  });
});

describe("preflightStatus", () => {
  it("is 204 for an allowed origin and 403 otherwise", () => {
    expect(preflightStatus(corsHeaders(SITE, [SITE], null))).toBe(204);
    expect(preflightStatus(corsHeaders("https://evil.example", [SITE], null))).toBe(403);
  });
});
