import { describe, it, expect } from "vitest";
import { cookAction, recipeErrorCopy } from "../cooked";

const TODAY = "2026-12-16";
const habit = (id: string, archived = false) => ({ id, archivedAt: archived ? "2026-12-01T00:00:00Z" : null });

describe("cookAction — what 'I cooked it' does", () => {
  it("completes the linked Cook at home habit", () => {
    expect(cookAction({ cookTrackableId: "t1" }, [habit("t1")], null, TODAY)).toEqual({ kind: "complete", trackableId: "t1" });
  });

  it("offers to create the habit when none is linked", () => {
    expect(cookAction({ cookTrackableId: null }, [habit("t1")], null, TODAY)).toEqual({ kind: "create_and_complete" });
  });

  it("offers to create it again when the linked habit was archived or deleted", () => {
    expect(cookAction({ cookTrackableId: "t1" }, [habit("t1", true)], null, TODAY)).toEqual({ kind: "create_and_complete" });
    expect(cookAction({ cookTrackableId: "gone" }, [habit("t1")], null, TODAY)).toEqual({ kind: "create_and_complete" });
  });

  it("allows one 'I cooked it' per recipe per day", () => {
    expect(cookAction({ cookTrackableId: "t1" }, [habit("t1")], TODAY, TODAY)).toEqual({ kind: "already_today" });
    expect(cookAction({ cookTrackableId: "t1" }, [habit("t1")], "2026-12-15", TODAY)).toEqual({ kind: "complete", trackableId: "t1" });
  });
});

describe("recipeErrorCopy", () => {
  it.each([
    ["daily_cap", /closed for today/i],
    ["busy", /busy/i],
    ["bad_answer", /couldn't make/i],
    ["not_configured", /switched on/i],
    ["unauthorized", /sign in/i],
    ["something_new", /went wrong/i],
  ])("%s", (status, copy) => {
    expect(recipeErrorCopy(status)).toMatch(copy);
  });
});
