# Plan — Groceries that remember, and Zepto orders in

## Problem
The pantry stores names only. Removing an item deletes it, so every restock means typing it again. Recipes can't tell 2 eggs from 12. Zepto orders never reach the pantry.

## Outcome
- You log an item once. After that it's one tap and an amount.
- Recipes cook from what's in stock, amounts included.
- Zepto orders fill the groceries on their own.

## G1 — Groceries list
- The Recipes tab becomes **Food**, with two parts: **Groceries** and **Cook**.
- `pantry_items` gains `quantity` (numeric, nullable), `unit` (g, kg, ml, L, pcs, dozen, pack, bunch), and `in_stock` (boolean).
- **Ran out** keeps the item, sets `in_stock` to false and clears the amount. Deleting needs an explicit "Forget". The item and its last unit stay remembered.
- **Adding:**
  - Typing shows remembered items that match.
  - Tapping one asks only for the amount, with its last unit already picked.
  - A new name asks for an amount and a unit once. The amount is optional.
- **In-stock rows:** each shows "Milk · 1 L", with − and + steps sized to the unit (100 g, 250 ml, 1 pc, half a kg or litre). Tap a row to edit it.
- **Cook:** recipes use in-stock items and send amounts as "paneer (200 g)".
  - The recipe function accepts items with an amount and still accepts plain names, so the old app keeps working.
  - The 40-item cap applies to what reaches the model. Your remembered list can be longer.
- Units live in `src/features/recipes/constants.ts`. A test keeps the SQL check in step with them.

## G2 — Zepto orders in
- Source: zepto.com in his Chrome, where he is signed in. Each order page lists product, pack size, units and price; there is no cleaner data feed behind it. The page text from "Order #" up to "Bill Summary" is saved (no address or phone) and imported by `npm run food:zepto`.
- Each order line, such as "Amul Taaza Toned Milk 500 ml Pouch × 2", becomes an item, an amount and a unit: Milk, 1 L.
- **Matching a product to an item:**
  - The first time a product appears, you confirm which item it is. A suggestion comes from the name.
  - After that, a product rule files it, like payee rules in Money.
  - Non-food lines (soap, batteries) get a "Not food" rule and never show again.
- A delivered order adds to the amounts in stock and marks those items in stock.

## Tests first
- **SQL:** the unit check, owner-only rows, and that Ran out keeps the row.
- **TS:**
  - amount steps per unit;
  - adding to an amount, and unit conversion where it's safe (g↔kg, ml↔L);
  - the prompt line format;
  - the old and new recipe request shapes;
  - parsing an order line into name, amount and unit.

## Rollout
Migration (add columns, reviewed, one transaction with RLS checks), `db:apply-sql`, redeploy `recipe`, then an APK.
