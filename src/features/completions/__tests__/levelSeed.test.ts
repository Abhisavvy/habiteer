import { describe, it, expect } from "vitest";
import { seedKnownLevel, isLevelUp } from "../derived";

describe("level-up detection — no fake LEVEL N! on the first completion", () => {
  it("does not seed a level before the wallet has loaded", () => {
    expect(seedKnownLevel(null, undefined)).toBeNull();
  });

  it("seeds from the loaded level, once", () => {
    expect(seedKnownLevel(null, 6)).toBe(6);
    expect(seedKnownLevel(6, 7)).toBe(6);
  });

  it("is a level-up only against a seeded level", () => {
    expect(isLevelUp(null, 6)).toBe(false); // the bug: an unseeded 1 read as "levelled up to 6"
    expect(isLevelUp(6, 6)).toBe(false);
    expect(isLevelUp(6, 7)).toBe(true);
  });
});
