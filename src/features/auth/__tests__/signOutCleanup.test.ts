import { describe, it, expect } from "vitest";
import { signOutCleanup } from "../signOutCleanup";

describe("signOutCleanup — nothing of the last account survives sign-out", () => {
  it("clears the cache, the widgets and the reminders", async () => {
    const ran: string[] = [];
    const failures = await signOutCleanup({
      clearQueries: async () => void ran.push("queries"),
      clearWidgets: async () => void ran.push("widgets"),
      cancelReminders: async () => void ran.push("reminders"),
    });
    expect(ran.sort()).toEqual(["queries", "reminders", "widgets"]);
    expect(failures).toEqual([]);
  });

  it("still runs the rest when one step fails, and reports which failed", async () => {
    const ran: string[] = [];
    const failures = await signOutCleanup({
      clearQueries: async () => void ran.push("queries"),
      clearWidgets: async () => {
        throw new Error("no widget host");
      },
      cancelReminders: async () => void ran.push("reminders"),
    });
    expect(ran.sort()).toEqual(["queries", "reminders"]);
    expect(failures).toEqual(["clearWidgets"]);
  });
});
