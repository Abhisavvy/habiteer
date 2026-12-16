import { describe, expect, it } from "vitest";
import { planOrder, type GroceryRule } from "../import-zepto";
import type { ZeptoOrder } from "../../src/features/recipes/zepto";

const ORDER: ZeptoOrder = {
  orderNo: "ABCD1234EXAMPLE",
  delivered: true,
  lines: [
    { product: "Sample Farms Toned Milk | Fresh", pack: "500 ml", units: 2, pricePaise: 5600, quantity: 1, unit: "L" },
    { product: "Sample Shine Floor Cleaner Liquid", pack: "1 ltr", units: 1, pricePaise: 19900, quantity: 1, unit: "L" },
    { product: "Tomato (Hybrid)", pack: "480 g - 500 g", units: 1, pricePaise: 2200, quantity: 480, unit: "g" },
    { product: "Sample Mystery Mix", pack: "Combo", units: 1, pricePaise: 9900, quantity: null, unit: null },
  ],
};

describe("planOrder — what an imported order does", () => {
  it("files lines that have a rule and leaves the rest to sort, with their line numbers", () => {
    const rules: GroceryRule[] = [
      { productKey: "sample farms toned milk fresh", itemName: "Milk", notFood: false },
      { productKey: "sample shine floor cleaner liquid", itemName: null, notFood: true },
    ];
    const plan = planOrder(ORDER, "2026-12-16", rules);
    expect(plan.map((l) => [l.lineNo, l.status, l.itemName])).toEqual([
      [1, "added", "Milk"],
      [2, "not_food", null],
      [3, "inbox", null],
      [4, "inbox", null],
    ]);
    expect(plan[0]).toMatchObject({ orderRef: "ABCD1234EXAMPLE", orderedOn: "2026-12-16", quantity: 1, unit: "L", pricePaise: 5600 });
  });

  it("imports nothing from an order that wasn't delivered", () => {
    expect(planOrder({ ...ORDER, delivered: false }, "2026-12-16", [])).toEqual([]);
  });
});
