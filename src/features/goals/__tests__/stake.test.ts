import { describe, it, expect } from "vitest";
import { GOAL_STAKE_MAX, GOAL_STAKE_MIN } from "@/features/gamification/constants";
import { stepStake } from "../derived";

describe("stepStake", () => {
  it("steps by the given amount inside the range", () => {
    expect(stepStake(30, 10)).toBe(40);
    expect(stepStake(30, -10)).toBe(20);
  });

  it("never goes below the minimum stake", () => {
    expect(stepStake(GOAL_STAKE_MIN, -10)).toBe(GOAL_STAKE_MIN);
  });

  it("never goes above the stake cap the server enforces", () => {
    expect(stepStake(GOAL_STAKE_MAX, 10)).toBe(GOAL_STAKE_MAX);
    expect(stepStake(GOAL_STAKE_MAX - 5, 10)).toBe(GOAL_STAKE_MAX);
  });
});
