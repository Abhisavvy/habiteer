/**
 * Imports Zepto orders into groceries (PLAN-groceries.md, G2).
 *
 *   npm run food:zepto -- --user <email> <order.json> [more.json …]            # dry run
 *   npm run food:zepto -- --user <email> <order.json> [more.json …] --apply
 *
 * Each file holds one order: { "placed": "16 Dec 2026, 12:13 PM" (the page's
 * "Order Placed at") or "placedOn": "YYYY-MM-DD", and "text": "<the order
 * page's text, from 'Order #' up to 'Bill Summary'>" }. Keep them outside the
 * repo (imports/zepto/); the text must not carry the address block.
 *
 * A line with a product rule is filed: food adds to that grocery's stock
 * (converting g↔kg and ml↔L) and marks it in stock; not-food is skipped. The
 * rest wait in the app's "From Zepto" list. Orders that weren't delivered
 * import nothing. A line is applied only when it is first stored, so
 * re-running adds nothing twice.
 */
import "dotenv/config";
import { readFileSync } from "node:fs";
import { Client } from "pg";
import { addAmounts, type GroceryUnit } from "../src/features/recipes/groceries";
import { normalizeItem } from "../src/features/recipes/pantry";
import { parsePlacedOn, parseZeptoOrder, productKey, type ZeptoOrder } from "../src/features/recipes/zepto";

type Query = (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; rowCount?: number | null }>;

export type GroceryRule = { productKey: string; itemName: string | null; notFood: boolean };

export type LinePlan = {
  orderRef: string;
  lineNo: number;
  orderedOn: string;
  product: string;
  pack: string;
  units: number;
  quantity: number | null;
  unit: GroceryUnit | null;
  pricePaise: number;
  status: "inbox" | "added" | "not_food";
  itemName: string | null;
};

/** Each line of a delivered order, filed by its product rule where there is one. */
export function planOrder(order: ZeptoOrder, placedOn: string, rules: GroceryRule[]): LinePlan[] {
  if (!order.delivered) return [];
  return order.lines.map((l, i) => {
    const rule = rules.find((r) => r.productKey === productKey(l.product));
    return {
      orderRef: order.orderNo,
      lineNo: i + 1,
      orderedOn: placedOn,
      product: l.product,
      pack: l.pack,
      units: l.units,
      quantity: l.quantity,
      unit: l.unit,
      pricePaise: l.pricePaise,
      status: rule ? (rule.notFood ? "not_food" : "added") : "inbox",
      itemName: rule && !rule.notFood ? rule.itemName : null,
    };
  });
}

/** Adds a filed line's amount to its grocery, putting it back in stock. */
async function addToStock(query: Query, userId: string, itemName: string, line: LinePlan): Promise<void> {
  const item = normalizeItem(itemName);
  if (!item) return;
  const cur = (
    await query(`select quantity, unit, in_stock from pantry_items where user_id = $1 and name_key = $2 for update`, [userId, item.key])
  ).rows[0];
  const stock = cur && cur.in_stock ? { quantity: cur.quantity === null ? null : Number(cur.quantity), unit: (cur.unit as GroceryUnit | null) ?? null } : { quantity: null, unit: null };
  const next = addAmounts(stock, { quantity: line.quantity, unit: line.unit });
  await query(
    `insert into pantry_items (user_id, name, name_key, source, quantity, unit, in_stock, last_seen_at)
     values ($1, $2, $3, 'order', $4, $5, true, now())
     on conflict (user_id, name_key) do update set quantity = excluded.quantity, unit = excluded.unit, in_stock = true, last_seen_at = now()`,
    [userId, item.name, item.key, next.quantity, next.unit],
  );
}

/** Stores and files the orders in one transaction. Returns how many lines were new, by status. */
export async function runImport(
  query: Query,
  userId: string,
  orders: { order: ZeptoOrder; placedOn: string }[],
): Promise<{ added: number; notFood: number; inbox: number; seen: number }> {
  const rules: GroceryRule[] = (
    await query(`select product_key, item_name, not_food from grocery_rules where user_id = $1`, [userId])
  ).rows.map((r) => ({ productKey: r.product_key as string, itemName: (r.item_name as string | null) ?? null, notFood: r.not_food as boolean }));
  const out = { added: 0, notFood: 0, inbox: 0, seen: 0 };
  await query("begin");
  try {
    for (const { order, placedOn } of orders) {
      for (const l of planOrder(order, placedOn, rules)) {
        const ins = await query(
          `insert into grocery_lines (user_id, source, order_ref, line_no, ordered_on, product, pack, units, quantity, unit, price_paise, status, item_name)
           values ($1, 'zepto', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
           on conflict (user_id, source, order_ref, line_no) do nothing returning id`,
          [userId, l.orderRef, l.lineNo, l.orderedOn, l.product.slice(0, 300), l.pack.slice(0, 80), l.units, l.quantity, l.unit, l.pricePaise, l.status, l.itemName],
        );
        if (!ins.rows.length) {
          out.seen++;
          continue;
        }
        if (l.status === "added" && l.itemName) await addToStock(query, userId, l.itemName, l);
        if (l.status === "added") out.added++;
        else if (l.status === "not_food") out.notFood++;
        else out.inbox++;
      }
    }
    await query("commit");
  } catch (e) {
    await query("rollback");
    throw e;
  }
  return out;
}

const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

async function main() {
  const email = arg("--user");
  const apply = process.argv.includes("--apply");
  const files = process.argv.slice(2).filter((a, i, all) => a.endsWith(".json") && all[i - 1] !== "--user");
  if (!email || !files.length) {
    console.error("Usage: npm run food:zepto -- --user <email> <order.json> [...] [--apply]");
    process.exit(1);
  }
  const orders = files.map((f) => {
    const j = JSON.parse(readFileSync(f, "utf8")) as { placedOn?: string; placed?: string; text: string };
    const placedOn = j.placedOn ?? (j.placed ? parsePlacedOn(j.placed) : null);
    if (!placedOn || !/^\d{4}-\d{2}-\d{2}$/.test(placedOn)) throw new Error(`${f}: needs placed ("16 Dec 2026, 12:13 PM") or placedOn (YYYY-MM-DD)`);
    const order = parseZeptoOrder(j.text);
    if (!order) throw new Error(`${f}: not a Zepto order page`);
    return { order, placedOn };
  });
  for (const { order, placedOn } of orders) {
    console.log(`${placedOn} ${order.delivered ? "delivered" : "not delivered"}: ${order.lines.length} lines`);
  }
  if (!apply) {
    console.log("Dry run. Add --apply to store these.");
    return;
  }
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try {
    const u = (await c.query(`select id from auth.users where email = $1`, [email])).rows[0];
    if (!u) throw new Error("No account with that email.");
    const res = await runImport((sql, params) => c.query(sql, params as unknown[]), u.id as string, orders);
    console.log(`Added to groceries: ${res.added}. Not food: ${res.notFood}. Waiting to sort: ${res.inbox}. Already imported: ${res.seen}.`);
  } finally {
    await c.end();
  }
}

if (process.argv[1]?.endsWith("import-zepto.ts")) {
  main().catch((e) => {
    console.error("FAILED:", (e as Error).message);
    process.exit(1);
  });
}
