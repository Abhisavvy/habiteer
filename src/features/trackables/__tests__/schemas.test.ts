import { describe, it, expect } from "vitest";
import { COIN_VALUE_MAX } from "@/features/gamification/constants";
import { insertTrackableSchema, updateTrackableSchema } from "../schemas";

/** True when the parse failed on coinValue itself, whatever else the sample lacks. */
const coinValueRejected = (r: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) =>
  !r.success && (r.error?.issues ?? []).some((i) => i.path[0] === "coinValue");

describe("trackable coin value", () => {
  it("accepts the cap", () => {
    expect(coinValueRejected(updateTrackableSchema.safeParse({ coinValue: COIN_VALUE_MAX }))).toBe(false);
  });

  it("rejects anything above the cap, on create and on edit", () => {
    expect(coinValueRejected(insertTrackableSchema.safeParse({ coinValue: COIN_VALUE_MAX + 1 }))).toBe(true);
    expect(coinValueRejected(updateTrackableSchema.safeParse({ coinValue: COIN_VALUE_MAX + 1 }))).toBe(true);
  });

  it("still rejects zero", () => {
    expect(coinValueRejected(updateTrackableSchema.safeParse({ coinValue: 0 }))).toBe(true);
  });
});
