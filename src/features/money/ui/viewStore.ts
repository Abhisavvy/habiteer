import { create } from "zustand";

export type MoneyUnit = "rupees" | "percent";

/**
 * ₹ or % for the category views (PLAN-category-share.md). Shared by the Money
 * tab's "By category" card and both overview screens, for the session.
 */
export const useMoneyUnit = create<{ unit: MoneyUnit; setUnit: (unit: MoneyUnit) => void }>((set) => ({
  unit: "rupees",
  setUnit: (unit) => set({ unit }),
}));
