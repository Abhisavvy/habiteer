import { describe, expect, it } from "vitest";
import { sortKeyAction } from "../sortKeys";

describe("sortKeyAction — keyboard sorting on a desktop", () => {
  it("files into the shown categories with 1 to 4", () => {
    expect(sortKeyAction({ key: "1" }, 4)).toEqual({ kind: "file", index: 0 });
    expect(sortKeyAction({ key: "4" }, 4)).toEqual({ kind: "file", index: 3 });
  });

  it("ignores a number past the categories shown", () => {
    expect(sortKeyAction({ key: "3" }, 2)).toBeNull();
    expect(sortKeyAction({ key: "5" }, 4)).toBeNull();
    expect(sortKeyAction({ key: "0" }, 4)).toBeNull();
  });

  it("marks a transfer with T and skips with S, either case", () => {
    expect(sortKeyAction({ key: "t" }, 4)).toEqual({ kind: "transfer" });
    expect(sortKeyAction({ key: "T" }, 4)).toEqual({ kind: "transfer" });
    expect(sortKeyAction({ key: "s" }, 4)).toEqual({ kind: "skip" });
  });

  it("leaves shortcuts with modifier keys alone, so copy and paste still work", () => {
    expect(sortKeyAction({ key: "s", metaKey: true }, 4)).toBeNull();
    expect(sortKeyAction({ key: "1", ctrlKey: true }, 4)).toBeNull();
    expect(sortKeyAction({ key: "t", altKey: true }, 4)).toBeNull();
  });

  it("does nothing while typing in a field", () => {
    expect(sortKeyAction({ key: "1", inField: true }, 4)).toBeNull();
  });
});
