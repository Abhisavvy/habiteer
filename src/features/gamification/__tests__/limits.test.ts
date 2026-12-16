import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { COIN_VALUE_MAX, DIFFICULTY_BASE, GOAL_STAKE_MAX, GOAL_STAKE_MIN } from "../constants";
import { stepCoinValue } from "../coins";

const sql = readFileSync(fileURLToPath(new URL("../../../lib/db/generated/constants.sql", import.meta.url).href), "utf8");

describe("economy limits", () => {
  it("lets a habit pay at least a hard habit's default", () => {
    expect(COIN_VALUE_MAX).toBeGreaterThanOrEqual(DIFFICULTY_BASE.hard);
  });

  it("keeps the stake cap above the stake floor", () => {
    expect(GOAL_STAKE_MAX).toBeGreaterThan(GOAL_STAKE_MIN);
  });

  it("mirrors both caps into the generated SQL the server checks against", () => {
    expect(sql).toMatch(new RegExp(`function public\\.coin_value_max\\(\\)[\\s\\S]*?select ${COIN_VALUE_MAX};`));
    expect(sql).toMatch(new RegExp(`function public\\.goal_stake_max\\(\\)[\\s\\S]*?select ${GOAL_STAKE_MAX};`));
  });
});

describe("stepCoinValue", () => {
  it("steps by the given amount inside the range", () => {
    expect(stepCoinValue(20, 1)).toBe(21);
    expect(stepCoinValue(20, -1)).toBe(19);
  });

  it("never goes below 1", () => {
    expect(stepCoinValue(1, -1)).toBe(1);
  });

  it("never goes above the cap", () => {
    expect(stepCoinValue(COIN_VALUE_MAX, 1)).toBe(COIN_VALUE_MAX);
  });

  it("pulls an old value above the cap back inside on the next tap", () => {
    expect(stepCoinValue(500, -1)).toBe(COIN_VALUE_MAX);
  });
});
