import { describe, expect, it } from "vitest";
import { rememberByDefault } from "../derived";

describe("rememberByDefault — re-filing a sorted payment leaves its payee rule alone", () => {
  it("remembers when sorting a payment for the first time", () => {
    expect(rememberByDefault("inbox")).toBe(true);
  });

  it("does not move the payee rule when a sorted payment is re-filed", () => {
    for (const s of ["confirmed", "transfer", "ignored"] as const) expect(rememberByDefault(s)).toBe(false);
  });
});
