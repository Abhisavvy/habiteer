import { describe, it, expect } from "vitest";
import { withoutPayment, countAfterFiling } from "../optimistic";

describe("sorting feels instant — the filed payment leaves the inbox before the server answers", () => {
  it("drops the filed payment from the cached inbox", () => {
    expect(withoutPayment([{ id: "a" }, { id: "b" }], "a")).toEqual([{ id: "b" }]);
  });

  it("leaves an inbox that hasn't loaded alone", () => {
    expect(withoutPayment(undefined, "a")).toBeUndefined();
  });

  it("counts one fewer to sort, never below zero", () => {
    expect(countAfterFiling(3)).toBe(2);
    expect(countAfterFiling(0)).toBe(0);
    expect(countAfterFiling(undefined)).toBeUndefined();
  });
});
