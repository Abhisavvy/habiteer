import { describe, it, expect } from "vitest";
import { siblingsToRedraw } from "../widgetGroups";

describe("one refresher per widget group redraws the rest", () => {
  it("has a habit list widget redraw every other habit widget", () => {
    expect(siblingsToRedraw("HabitWidget").sort()).toEqual(
      ["CompanionWidget", "ComboWidget", "QuestWidget", "StreakWidget", "TodayWidgetExpanded"].sort(),
    );
    expect(siblingsToRedraw("TodayWidgetExpanded")).toContain("HabitWidget");
  });

  it("has Sort the loot redraw the money and pantry widgets", () => {
    expect(siblingsToRedraw("SortWidget").sort()).toEqual(["BudgetWatchWidget", "MonthPulseWidget", "PantryWidget"]);
  });

  it("redraws nothing for a widget that doesn't refresh itself", () => {
    expect(siblingsToRedraw("ComboWidget")).toEqual([]);
  });
});
