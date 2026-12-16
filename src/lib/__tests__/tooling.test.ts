import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { testTarget } from "../db/testTarget";
import { buildConstantsSql } from "../../../scripts/sqlConstants";

const root = fileURLToPath(new URL("../../../", import.meta.url).href);
const read = (f: string) => readFileSync(join(root, f), "utf8");

const PROD = { EXPO_PUBLIC_SUPABASE_URL: "https://prodref.supabase.co", DATABASE_URL: "postgres://u:p@db.prodref.supabase.co:5432/postgres" };
const TEST = { TEST_SUPABASE_URL: "http://127.0.0.1:54321", TEST_SUPABASE_ANON_KEY: "k", TEST_DATABASE_URL: "postgres://u:p@127.0.0.1:54322/postgres" };

describe("the database suite never runs against production", () => {
  it("runs against a separate test project", () => {
    expect(testTarget({ ...PROD, ...TEST }).url).toBe(TEST.TEST_SUPABASE_URL);
  });

  it("refuses the production project's API", () => {
    expect(() => testTarget({ ...PROD, ...TEST, TEST_SUPABASE_URL: PROD.EXPO_PUBLIC_SUPABASE_URL })).toThrow(/production/);
  });

  it("refuses the production database", () => {
    expect(() => testTarget({ ...PROD, ...TEST, TEST_DATABASE_URL: PROD.DATABASE_URL })).toThrow(/production/);
  });

  it("refuses to guess when the test variables are missing", () => {
    expect(() => testTarget(PROD)).toThrow(/TEST_SUPABASE_URL/);
  });
});

describe("constants.sql matches constants.ts (CLAUDE.md: drift is a breaking bug)", () => {
  it("is exactly what the generator builds today", () => {
    expect(read("src/lib/db/generated/constants.sql")).toBe(buildConstantsSql());
  });
});

describe("tooling", () => {
  it("pins every dependency instead of taking whatever is newest", () => {
    const pkg = JSON.parse(read("package.json"));
    const all = { ...pkg.dependencies, ...pkg.devDependencies } as Record<string, string>;
    expect(Object.entries(all).filter(([, v]) => v === "*" || v === "latest")).toEqual([]);
  });

  it("declares the navigation packages the code imports", () => {
    const deps = JSON.parse(read("package.json")).dependencies;
    expect(deps["@react-navigation/native"]).toBeDefined();
    expect(deps["react-native-safe-area-context"]).toBeDefined();
  });

  it("deploys the web build only from a clean, checked tree, stamped with its commit", () => {
    const deploy = read("scripts/deploy-web.sh");
    expect(deploy).toMatch(/git status --porcelain/);
    expect(deploy).toMatch(/tsc --noEmit/);
    expect(deploy).toMatch(/npm test/);
    expect(deploy).toMatch(/version\.txt/);
  });

  it("has no League code left in the app", () => {
    expect(existsSync(join(root, "app/leaderboard.tsx"))).toBe(false);
    expect(existsSync(join(root, "src/features/leaderboard"))).toBe(false);
    expect(read("src/features/gamification/constants.ts")).not.toMatch(/LEAGUE_/);
  });
});
