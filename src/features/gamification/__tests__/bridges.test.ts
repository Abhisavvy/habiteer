import { describe, it, expect } from "vitest";
import { currentStreak, longestStreakEver } from "../streak";

// 2026-12-14 is a Monday.
const TODAY = "2026-12-14";

describe("freeze bridges — a bridged day counts as done, in both walks", () => {
  it("carries the current streak across a bridged day", () => {
    const done = ["2026-12-10", "2026-12-11", "2026-12-13"];
    expect(currentStreak(done, {}, TODAY)).toBe(1); // the gap on the 12th breaks it
    expect(currentStreak(done, { bridged: ["2026-12-12"] }, TODAY)).toBe(4);
  });

  it("still breaks at a missed day that was not bridged", () => {
    const done = ["2026-12-09", "2026-12-11", "2026-12-13"];
    expect(currentStreak(done, { bridged: ["2026-12-12"] }, TODAY)).toBe(3);
  });

  it("counts a bridged day in the longest streak too", () => {
    const done = ["2026-12-01", "2026-12-02", "2026-12-04", "2026-12-05"];
    expect(longestStreakEver(done, {}, TODAY)).toBe(2);
    expect(longestStreakEver(done, { bridged: ["2026-12-03"] }, TODAY)).toBe(5);
  });

  it("counts a bridged week as met, whatever its completions", () => {
    // Quota 2 a week. Week of 30 Nov met, week of 7 Dec missed but bridged, this week open.
    const done = ["2026-11-30", "2026-12-02", "2026-12-14"];
    const opts = { period: "week" as const, quota: 2 };
    expect(currentStreak(done, opts, TODAY)).toBe(0);
    expect(currentStreak(done, { ...opts, bridged: ["2026-12-07"] }, TODAY)).toBe(2);
    expect(longestStreakEver(done, { ...opts, bridged: ["2026-12-07"] }, TODAY)).toBe(2);
  });
});
