import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { QUERY_DEFAULTS } from "../query/defaults";

const root = fileURLToPath(new URL("../../../", import.meta.url).href);
const read = (f: string) => readFileSync(join(root, f), "utf8");
function sources(dir: string): string[] {
  return readdirSync(join(root, dir)).flatMap((name) => {
    const rel = join(dir, name);
    if (statSync(join(root, rel)).isDirectory()) return name === "__tests__" ? [] : sources(rel);
    return /\.tsx?$/.test(name) ? [rel] : [];
  });
}
const appCode = () => [...sources("app"), ...sources("src")].filter((f) => !f.startsWith("src/lib/db"));

describe("review batch 5 — speed, battery and size", () => {
  it("keeps queries fresh for 30 seconds and retries once", () => {
    expect(QUERY_DEFAULTS).toEqual({ staleTime: 30_000, retry: 1 });
    expect(read("app/_layout.tsx")).toMatch(/defaultOptions:\s*\{\s*queries:\s*QUERY_DEFAULTS/);
  });

  it("reads the user id from the stored session, not a network call per request", () => {
    expect(appCode().filter((f) => /auth\.getUser\(\)/.test(read(f)))).toEqual([]);
  });

  it("never makes a save wait for its refetch", () => {
    const waiting = /onSuccess:\s*\(\)\s*=>\s*(qc|queryClient)\.invalidateQueries\(/;
    expect(appCode().filter((f) => waiting.test(read(f)))).toEqual([]);
  });

  it("wakes the phone for one widget per group; the rest are redrawn by it", () => {
    const config = read("app.config.ts");
    const periodic = [...config.matchAll(/name: "(\w*Widget\w*)",[\s\S]*?updatePeriodMillis: (\d+)/g)]
      .filter((m) => Number(m[2]) > 0)
      .map((m) => m[1]);
    expect(periodic).toEqual(["HabitWidget", "TodayWidgetExpanded", "SortWidget"]);
  });

  it("refreshes the session only while the app is in front", () => {
    expect(read("src/lib/supabase/client.ts")).toMatch(/startAutoRefresh\(\)[\s\S]*stopAutoRefresh\(\)/);
  });

  it("keeps the server schema libraries out of the app bundle", () => {
    expect(appCode().filter((f) => /from "(drizzle-zod|drizzle-orm[^"]*|@\/lib\/db\/schema)"/.test(read(f)))).toEqual([]);
  });
});
