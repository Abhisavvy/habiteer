import { supabase } from "@/lib/supabase/client";
import { moneyToday } from "@/features/money/ui/balance";
import { prevMonthWindow } from "./lifeWindow";
import { fetchCategories, fetchInboxCount, fetchRange } from "@/features/money/ui/api";
import { monthBounds, shiftMonth } from "@/features/money/ui/insights";
import { fetchBudgetStatus } from "@/features/money/goals/api";
import { fetchInboxClearDays, fetchQuestClaims } from "@/features/quests/api";
import { fetchPantry } from "@/features/recipes/api";
import { buildMoneySnapshot, buildPantrySnapshot, type MoneyWidgetSnapshot, type PantryWidgetSnapshot } from "./lifeSnapshot";
import { saveLifeFetchedAt, saveMoneySnapshot, savePantrySnapshot } from "./storage";

/**
 * Background refresh for the Money and Pantry widgets, run by the widget task
 * handler on Android's widget update. Payments arrive on the server from bank
 * emails, not on the phone, so without this the money widgets would only
 * change when the app is opened. Uses the saved Supabase session; returns
 * null when nobody is signed in. Throws on a network error so the caller keeps
 * the last snapshot.
 */
export async function refreshLifeSnapshots(now: string): Promise<{ money: MoneyWidgetSnapshot; pantry: PantryWidgetSnapshot } | null> {
  const { data } = await supabase.auth.getSession();
  if (!data.session) return null;
  // Mark the fetch first, so the other widgets updating at the same moment don't fetch too.
  await saveLifeFetchedAt(now);

  const today = moneyToday();
  const month = today.slice(0, 7);
  const b = monthBounds(month);
  const pb = prevMonthWindow(today); // last month only up to today's day: all the pace comparison reads
  const [rows, prevRows, categories, budgets, toSort, inboxClearDays, questClaims, groceries] = await Promise.all([
    fetchRange(b.start, b.end),
    fetchRange(pb.start, pb.end),
    fetchCategories(),
    fetchBudgetStatus(b.start),
    fetchInboxCount(),
    fetchInboxClearDays(),
    fetchQuestClaims(),
    fetchPantry(),
  ]);
  const money = buildMoneySnapshot({ today, now, rows, prevRows, categories, budgets, toSort, inboxClearDays, questClaims });
  const pantry = buildPantrySnapshot(groceries, now);
  await Promise.all([saveMoneySnapshot(money), savePantrySnapshot(pantry)]);
  return { money, pantry };
}
