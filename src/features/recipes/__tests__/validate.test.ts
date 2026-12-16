import { describe, it, expect } from "vitest";
import { validateRecipe, validateOptions, mentionsMeat, mentionsEgg } from "../validate";
import type { RecipeAsk } from "../types";

const ASK: RecipeAsk = {
  pantry: ["paneer", "onion", "tomato", "rice"],
  cuisine: "north_indian",
  minutes: 30,
  prefs: { diet: "veg", spice: "medium", servings: 2 },
};

/** A valid model answer, as JSON from the model (0 and "" mean "none"). */
const good = () => ({
  title: "Paneer bhurji",
  cuisine: "north_indian",
  minutes: 20,
  servings: 2,
  diet: "veg",
  uses: [{ item: "paneer", qty: "200 g" }, { item: "onion", qty: "1 medium" }],
  staples: ["oil", "salt", "turmeric"],
  missing: [{ item: "green chilli", optional: true, swap: "a pinch more red chilli powder" }],
  steps: [
    { text: "Heat 1 tbsp oil and fry the onion until soft.", timer_sec: 240 },
    { text: "Add the crumbled paneer and stir.", timer_sec: 0 },
  ],
  safety: "",
});

describe("validateRecipe", () => {
  it("accepts a good answer and turns 0 and empty strings into null", () => {
    const r = validateRecipe(good(), ASK);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.recipe.steps[1].timer_sec).toBeNull();
    expect(r.recipe.safety).toBeNull();
    expect(r.recipe.missing[0].swap).toBe("a pinch more red chilli powder");
  });

  it("rejects a missing field", () => {
    const { steps: _s, ...noSteps } = good();
    expect(validateRecipe(noSteps, ASK)).toMatchObject({ ok: false, reason: expect.stringMatching(/steps/) });
  });

  it("rejects a step timer under 10 seconds or over 3 hours", () => {
    const short = good(); short.steps[0].timer_sec = 5;
    const long = good(); long.steps[0].timer_sec = 3 * 3600 + 1;
    expect(validateRecipe(short, ASK).ok).toBe(false);
    expect(validateRecipe(long, ASK).ok).toBe(false);
  });

  it("rejects more than 2 missing ingredients", () => {
    const r = good();
    r.missing = ["a", "b", "c"].map((item) => ({ item, optional: true, swap: "skip it" }));
    expect(validateRecipe(r, ASK)).toMatchObject({ ok: false, reason: expect.stringMatching(/missing/) });
  });

  it("rejects a missing ingredient that is required and has no swap", () => {
    const r = good();
    r.missing = [{ item: "cream", optional: false, swap: "" }];
    expect(validateRecipe(r, ASK).ok).toBe(false);
  });

  it("counts an ingredient the pantry does not have as missing, even when the model lists it under 'uses'", () => {
    const r = good();
    r.uses.push({ item: "capsicum", qty: "1" }, { item: "cream", qty: "2 tbsp" });
    expect(validateRecipe(r, ASK)).toMatchObject({ ok: false, reason: expect.stringMatching(/missing/) });
  });

  it("matches pantry items loosely: 'onions' and 'red onion' both count as the pantry's onion", () => {
    const r = good();
    r.uses = [{ item: "red onion", qty: "1" }, { item: "Tomatoes", qty: "2" }, { item: "paneer", qty: "200 g" }];
    expect(validateRecipe(r, ASK).ok).toBe(true);
  });

  it("rejects meat, fish or egg in a veg recipe, wherever it appears", () => {
    const inTitle = good(); inTitle.title = "Chicken bhurji";
    const inStaples = good(); inStaples.staples.push("fish sauce");
    const egg = good(); egg.missing = [{ item: "eggs", optional: true, swap: "skip" }];
    for (const r of [inTitle, inStaples, egg]) expect(validateRecipe(r, ASK)).toMatchObject({ ok: false, reason: expect.stringMatching(/veg/) });
  });

  it("allows eggs but not meat for an egg diet", () => {
    const ask: RecipeAsk = { ...ASK, pantry: [...ASK.pantry, "eggs"], prefs: { ...ASK.prefs, diet: "egg" } };
    const egg = good(); egg.uses.push({ item: "eggs", qty: "2" }); egg.diet = "egg"; egg.safety = "Cook the eggs until set.";
    const meat = good(); meat.title = "Keema pav";
    expect(validateRecipe(egg, ask).ok).toBe(true);
    expect(validateRecipe(meat, ask).ok).toBe(false);
  });

  it("needs a safety note when a recipe uses meat or eggs", () => {
    const ask: RecipeAsk = { ...ASK, pantry: ["chicken", "onion"], prefs: { ...ASK.prefs, diet: "nonveg" } };
    const r = good(); r.uses = [{ item: "chicken", qty: "300 g" }]; r.diet = "nonveg"; r.safety = "";
    expect(validateRecipe(r, ask)).toMatchObject({ ok: false, reason: expect.stringMatching(/safety/) });
    r.safety = "Cook the chicken until the juices run clear, with no pink inside.";
    expect(validateRecipe(r, ask).ok).toBe(true);
  });

  it("rejects a recipe that takes longer than the time asked for", () => {
    const r = good(); r.minutes = 50;
    expect(validateRecipe(r, ASK)).toMatchObject({ ok: false, reason: expect.stringMatching(/minutes/) });
  });
});

describe("word lists", () => {
  it("does not mistake eggplant, hamburger buns or 'andaaz' for egg or meat", () => {
    expect(mentionsEgg("eggplant bharta")).toBe(false);
    expect(mentionsMeat("andaaz curry")).toBe(false);
    expect(mentionsEgg("anda curry")).toBe(true);
    expect(mentionsMeat("prawn masala")).toBe(true);
    expect(mentionsMeat("chicken")).toBe(true);
  });
});

describe("validateOptions", () => {
  const option = (title: string, minutes = 20) => ({
    title, cuisine: "north_indian", minutes, uses: ["paneer", "onion"], missing: [], blurb: "Quick and filling.",
  });

  it("returns up to three valid options", () => {
    const r = validateOptions({ options: [option("A"), option("B"), option("C"), option("D")] }, ASK);
    expect(r.ok && r.options.map((o) => o.title)).toEqual(["A", "B", "C"]);
  });

  it("drops options that break the rules and fails when none are left", () => {
    const r = validateOptions({ options: [option("Chicken tikka"), option("Slow dal", 90)] }, ASK);
    expect(r.ok).toBe(false);
  });

  it("keeps the good ones when only some break the rules", () => {
    const r = validateOptions({ options: [option("Chicken tikka"), option("Paneer bhurji")] }, ASK);
    expect(r.ok && r.options.map((o) => o.title)).toEqual(["Paneer bhurji"]);
  });
});
