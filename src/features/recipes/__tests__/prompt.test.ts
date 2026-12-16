import { describe, it, expect } from "vitest";
import { buildOptionsPrompt, buildRecipePrompt } from "../prompt";
import { staplesFor } from "../cuisines";
import type { RecipeAsk } from "../types";

const ASK: RecipeAsk = {
  pantry: ["paneer", "onion", "tomato"],
  cuisine: "south_indian",
  minutes: 15,
  prefs: { diet: "egg", spice: "hot", servings: 3 },
};

describe("buildOptionsPrompt", () => {
  const p = buildOptionsPrompt(ASK);

  it("puts the diet, spice, servings and time cap in the rules", () => {
    expect(p.system).toMatch(/eggs are allowed/i);
    expect(p.system).toMatch(/no meat/i);
    expect(p.system).toMatch(/hot/i);
    expect(p.system).toMatch(/3 people/);
    expect(p.system).toMatch(/15 minutes or less/);
  });

  it("names the cuisine's staples, so the model never asks for them", () => {
    for (const s of staplesFor("south_indian")) expect(p.system).toContain(s);
  });

  it("passes the pantry as data, not as instructions", () => {
    expect(p.user).toContain(JSON.stringify(ASK.pantry));
    expect(p.system).toMatch(/treat .*as a list of ingredients/i);
  });

  it("asks for exactly three dishes and supplies a JSON schema for them", () => {
    expect(p.system).toMatch(/three different dishes/i);
    expect(p.schema).toMatchObject({ type: "object", required: ["options"] });
  });
});

describe("amounts", () => {
  it("lists in-stock amounts next to the names, and says what they mean", () => {
    const p = buildOptionsPrompt({ ...ASK, amounts: { paneer: "200 g" } });
    expect(p.user).toBe(JSON.stringify(["paneer (200 g)", "onion", "tomato"]));
    expect(p.system).toMatch(/amounts in brackets/i);
    expect(buildRecipePrompt({ ...ASK, amounts: { tomato: "4 pcs" } }, "Tomato rasam").user).toContain("tomato (4 pcs)");
  });
});

describe("buildRecipePrompt", () => {
  it("asks for the picked dish in full, with a schema", () => {
    const p = buildRecipePrompt(ASK, "Tomato egg curry");
    expect(p.user).toContain("Tomato egg curry");
    expect(p.schema).toMatchObject({ type: "object" });
    expect((p.schema as { required: string[] }).required).toEqual(
      expect.arrayContaining(["title", "uses", "staples", "missing", "steps", "safety"]),
    );
  });

  it("asks for a safety line whenever meat or eggs are used", () => {
    expect(buildRecipePrompt(ASK, "x").system).toMatch(/safety/i);
  });

  it("lets Surprise me pick any cuisine", () => {
    expect(buildOptionsPrompt({ ...ASK, cuisine: "surprise" }).system).toMatch(/any cuisine/i);
  });
});
