import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { bundleMoney, bundleRecipes, OUTFILE, RECIPES_OUTFILE } from "../sync-edge-shared";

describe("supabase/functions/_shared/money.js", () => {
  it("matches a fresh bundle of src/features/money (run `npm run edge:sync` if this fails)", async () => {
    expect(readFileSync(OUTFILE, "utf8")).toBe(await bundleMoney());
  });

  it("exports what the Deno wrapper imports", async () => {
    const mod = await import(OUTFILE);
    expect(typeof mod.handleIngest).toBe("function");
    expect(typeof mod.sha256Hex).toBe("function");
    expect(mod.INGEST_RATE_LIMIT_PER_HOUR).toBe(120);
  });
});

describe("supabase/functions/_shared/recipes.js", () => {
  it("matches a fresh bundle of src/features/recipes (run `npm run edge:sync` if this fails)", async () => {
    expect(readFileSync(RECIPES_OUTFILE, "utf8")).toBe(await bundleRecipes());
  });

  it("exports what the Deno wrapper imports", async () => {
    const mod = await import(RECIPES_OUTFILE);
    expect(typeof mod.handleRecipe).toBe("function");
    expect(typeof mod.geminiModel).toBe("function");
    expect(mod.RECIPE_DAILY_CAP).toBe(30);
  });
});
