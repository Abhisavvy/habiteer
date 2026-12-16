import { describe, it, expect } from "vitest";
import { buildWidgetSnapshot, isStaleSnapshot, staleView } from "../snapshot";
import type { Trackable } from "@/features/trackables/api";

const habit: Trackable = {
  id: "h1", kind: "habit", name: "Read", emoji: "📚", difficulty: "easy", coinValue: 10, goalType: "build",
  period: "day", quota: 1, weekdays: null, dueOn: null, reminderTime: null, why: null, archivedAt: null, createdAt: "2026-12-01T00:00:00Z",
} as Trackable;

describe("dated widget snapshots", () => {
  it("stamps the snapshot with the day it was built for", () => {
    expect(buildWidgetSnapshot([habit], [], 0, 0, "2026-12-16", 5).day).toBe("2026-12-16");
  });

  it("is stale on any other day, and when it was never built", () => {
    const s = buildWidgetSnapshot([habit], [], 0, 0, "2026-12-16", 5);
    expect(isStaleSnapshot(s, "2026-12-16")).toBe(false);
    expect(isStaleSnapshot(s, "2026-12-17")).toBe(true);
    expect(isStaleSnapshot({ ...s, day: null }, "2026-12-16")).toBe(true);
  });

  it("shows no rows to tap when stale, so yesterday's list can't complete anything today", () => {
    const s = staleView(buildWidgetSnapshot([habit], [], 0, 0, "2026-12-16", 5));
    expect(s.items).toEqual([]);
    expect(s.stale).toBe(true);
    expect(s.doneToday).toBe(0);
    expect(s.totalDue).toBe(0);
  });
});
