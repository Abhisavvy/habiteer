import { describe, it, expect } from "vitest";
import { fetchAllPages, completionsWindowStart } from "../paging";

describe("fetchAllPages — past the 1,000-row cap", () => {
  it("keeps asking until a page comes back short", async () => {
    const rows = Array.from({ length: 2345 }, (_, i) => i);
    const asked: [number, number][] = [];
    const got = await fetchAllPages(async (from, to) => {
      asked.push([from, to]);
      return rows.slice(from, to + 1);
    }, 1000);
    expect(got).toHaveLength(2345);
    expect(asked).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
  });

  it("asks once more after an exactly full page, then stops", async () => {
    const rows = Array.from({ length: 1000 }, (_, i) => i);
    const asked: number[] = [];
    const got = await fetchAllPages(async (from, to) => {
      asked.push(from);
      return rows.slice(from, to + 1);
    }, 1000);
    expect(got).toHaveLength(1000);
    expect(asked).toEqual([0, 1000]);
  });
});

describe("completionsWindowStart", () => {
  it("is 400 days back by default", () => {
    expect(completionsWindowStart("2026-12-16")).toBe("2025-11-11");
  });
});
