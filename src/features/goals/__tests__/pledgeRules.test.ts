import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { GOAL_MIN_WINDOW_DAYS, GOAL_STAKE_MAX, GOAL_STAKE_MIN, GOAL_STAKE_STEP, GOAL_WEEK_PRESETS } from "@/features/gamification/constants";

const panel = readFileSync(fileURLToPath(new URL("../components/GoalPanel.tsx", import.meta.url).href), "utf8");

describe("pledge rules live in constants.ts (CLAUDE.md: one source of truth)", () => {
  it("offers windows no shorter than the server's minimum", () => {
    expect(Math.min(...GOAL_WEEK_PRESETS) * 7).toBeGreaterThanOrEqual(GOAL_MIN_WINDOW_DAYS);
  });

  it("steps the stake so both the floor and the cap are reachable", () => {
    expect(GOAL_STAKE_MIN % GOAL_STAKE_STEP).toBe(0);
    expect(GOAL_STAKE_MAX % GOAL_STAKE_STEP).toBe(0);
  });

  it("keeps no copy of them in the pledge panel", () => {
    expect(panel).not.toMatch(/const (WEEK_PRESETS|STAKE_STEP) =/);
  });
});
