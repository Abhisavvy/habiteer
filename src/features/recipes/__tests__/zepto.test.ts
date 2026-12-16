import { describe, expect, it } from "vitest";
import { defaultChoice, parsePack, parsePlacedOn, parseZeptoOrder, productKey, suggestItem } from "../zepto";

// Invented order in the layout of zepto.com's order page (account header removed).
const ORDER = `Order #ABCD1234EXAMPLE

5 items

Shipment 1
Shipment 2
SHIPMENT 1
Delivered

Arrived in

10 MINS
4 items in shipment

Sample Farms Toned Milk | Fresh

500 ml

2 units

₹56

Sample Bakery Whole Wheat Bread

400 gm

1 unit

₹45

₹50

Tomato (Hybrid)

480 g - 500 g

1 unit

₹22

Sample Shine Floor Cleaner Liquid

1 ltr

1 unit

₹199

₹230

SHIPMENT 2
Delivered

Arrived in

9 MINS
1 item in shipment

Sample Nuts Almonds / Badam

1 pack (200 g)

1 unit

₹299

Rate Order
Order Again`;

describe("parsePack — a pack size as an amount", () => {
  it.each([
    ["500 ml", 1, { quantity: 500, unit: "ml" }],
    ["500 ml", 2, { quantity: 1, unit: "L" }],
    ["1 ltr", 1, { quantity: 1, unit: "L" }],
    ["430 gm", 1, { quantity: 430, unit: "g" }],
    ["900 g - 1 kg", 1, { quantity: 900, unit: "g" }],
    ["1 kg", 3, { quantity: 3, unit: "kg" }],
    ["1 pack (70 g)", 2, { quantity: 140, unit: "g" }],
    ["12 pcs", 1, { quantity: 12, unit: "pcs" }],
    ["1 pc", 2, { quantity: 2, unit: "pcs" }],
    ["6 pieces", 1, { quantity: 6, unit: "pcs" }],
    ["2 x 200 g", 1, { quantity: 400, unit: "g" }],
    ["1 bunch", 1, { quantity: 1, unit: "bunch" }],
    ["1 dozen", 1, { quantity: 1, unit: "dozen" }],
  ])("%s × %i", (pack, units, want) => {
    expect(parsePack(pack, units)).toEqual(want);
  });
  it("gives no amount for a pack it can't read", () => {
    expect(parsePack("Combo", 1)).toEqual({ quantity: null, unit: null });
  });
});

describe("parseZeptoOrder", () => {
  it("reads the order number, delivery and every line across shipments", () => {
    const o = parseZeptoOrder(ORDER)!;
    expect(o.orderNo).toBe("ABCD1234EXAMPLE");
    expect(o.delivered).toBe(true);
    expect(o.lines.map((l) => [l.product, l.pack, l.units, l.pricePaise])).toEqual([
      ["Sample Farms Toned Milk | Fresh", "500 ml", 2, 5600],
      ["Sample Bakery Whole Wheat Bread", "400 gm", 1, 4500],
      ["Tomato (Hybrid)", "480 g - 500 g", 1, 2200],
      ["Sample Shine Floor Cleaner Liquid", "1 ltr", 1, 19900],
      ["Sample Nuts Almonds / Badam", "1 pack (200 g)", 1, 29900],
    ]);
    expect(o.lines[0]).toMatchObject({ quantity: 1, unit: "L" });
  });
  it("marks a cancelled order as not delivered", () => {
    const o = parseZeptoOrder(ORDER.replaceAll("Delivered", "Cancelled"))!;
    expect(o.delivered).toBe(false);
  });
  it("returns null for a page that isn't an order", () => {
    expect(parseZeptoOrder("Please Login\nPlease login to check orders.")).toBeNull();
  });
});

describe("suggestItem — what a product is in the kitchen", () => {
  it.each([
    ["Sample Farms Toned Milk | Fresh", "Milk"],
    ["Sample Bakery Zero Maida Whole Wheat Bread", "Bread"],
    ["Tomato (Hybrid)", "Tomato"],
    ["Sample Secret Dark Soy Sauce, Rich", "Soy sauce"],
    ["Sample Secret White Chilli Vinegar, With Green Chilli", "Vinegar"],
    ["Sample Good Walnut / Akhrot Broken Kernels", "Walnut"],
    ["Sample Nuts Almonds / Badam", "Almond"],
    ["Potato", "Potato"],
    ["Sample Fresh Paneer Block", "Paneer"],
    ["Samplebrand - Zero Maida Whole Wheat Bread", "Bread"],
    ["Sample Original Chicken Momos | No Soya", "Momo"],
    ["Sample Dark Chocolate Bar", "Chocolate"],
    ["Ridge Gourd", "Ridge gourd"],
  ])("%s → %s", (product, name) => {
    expect(suggestItem(product)).toEqual({ name, notFood: false });
  });
  it.each([
    "Sample Shine Floor Cleaner Liquid",
    "Sample Garbage Bags Extra Large (30 Pieces)",
    "Sample Freezer Bag Medium | 25 x 23 cm",
    "Sample Filter Cigarettes",
    "Sample Double Nutrition Cat Adult",
    "Sample Lemon Bathroom Cleaner Liquid",
  ])("%s is not food", (product) => {
    expect(suggestItem(product).notFood).toBe(true);
  });
  it("has no suggestion for a product it doesn't know", () => {
    expect(suggestItem("Sample Mystery Mix")).toEqual({ name: null, notFood: false });
  });
});

describe("productKey", () => {
  it("ignores case, punctuation and spacing, so a rule survives small renames", () => {
    expect(productKey("Sample Farms Toned Milk | Fresh")).toBe(productKey("sample farms  toned milk - fresh"));
  });
});

describe("defaultChoice — what one tap files a line as", () => {
  const groceries = [{ name: "Doodh milk", key: "doodh milk" }, { name: "Milk", key: "milk" }];
  it("uses your own grocery's name when the suggestion matches it", () => {
    expect(defaultChoice("Sample Farms Toned MILK", groceries)).toEqual({ itemName: "Milk" });
  });
  it("suggests not food, a new name, or nothing", () => {
    expect(defaultChoice("Sample Floor Cleaner", groceries)).toEqual({ notFood: true });
    expect(defaultChoice("Tomato (Hybrid)", groceries)).toEqual({ itemName: "Tomato" });
    expect(defaultChoice("Sample Mystery Mix", groceries)).toBeNull();
  });
});

describe("parsePlacedOn", () => {
  it("reads the order page's 'Order Placed at' time as an IST day", () => {
    expect(parsePlacedOn("16 Dec 2026, 12:13 PM")).toBe("2026-12-16");
    expect(parsePlacedOn("09 Dec 2026, 12:18 PM")).toBe("2026-12-09");
    expect(parsePlacedOn("1 Jan 2027, 9:00 AM")).toBe("2027-01-01");
    expect(parsePlacedOn("yesterday")).toBeNull();
  });
});
