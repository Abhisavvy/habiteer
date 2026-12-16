import { describe, expect, it } from "vitest";
import { goBack } from "../goBack";

const nav = (canGoBack: boolean) => {
  const calls: string[] = [];
  return {
    calls,
    canGoBack: () => canGoBack,
    back: () => calls.push("back"),
    replace: (to: string) => calls.push(`replace ${to}`),
  };
};

describe("goBack — the back button always goes somewhere", () => {
  it("goes back when there is a screen behind this one", () => {
    const n = nav(true);
    goBack("/money", n);
    expect(n.calls).toEqual(["back"]);
  });
  it("goes to the parent screen when opened straight from a widget, a link or a refresh", () => {
    const n = nav(false);
    goBack("/money", n);
    expect(n.calls).toEqual(["replace /money"]);
  });
  it("falls back to Today when no parent is given", () => {
    const n = nav(false);
    goBack(undefined, n);
    expect(n.calls).toEqual(["replace /"]);
  });
});
