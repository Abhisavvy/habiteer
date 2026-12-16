import { useEffect, useState } from "react";
import { getWidgetInfo, requestWidgetUpdate } from "react-native-android-widget";
import { useTrackablesQuery } from "@/features/trackables/useTrackables";
import { useCompletionsQuery, useCoinBalanceQuery, useFreezeBridgesQuery, useLevelQuery } from "@/features/completions/useCompletions";
import { useProfileQuery } from "@/features/profile/useProfile";
import { useQuestClaimsQuery } from "@/features/quests/useQuests";
import { today } from "@/features/trackables/today";
import { moneyToday } from "@/features/money/ui/balance";
import { buildWidgetSnapshot, capSnapshotRows, rowsForHeight, rowsForHeightExpanded, PERSIST_MAX_ROWS } from "./snapshot";
import { saveSnapshot } from "./storage";
import { HabitWidget } from "./HabitWidget";
import { TodayWidgetExpanded } from "./TodayWidgetExpanded";
import { CompanionWidget } from "./CompanionWidget";
import { StreakWidget } from "./StreakWidget";
import { ComboWidget } from "./ComboWidget";
import { QuestWidget } from "./QuestWidget";
import { WIDGET_NAMES } from "./taskHandler";
import { useCategoriesQuery, useInboxCountQuery, useRangeQuery } from "@/features/money/ui/useMoney";
import { useBudgetStatusQuery } from "@/features/money/goals/useMoneyGoals";
import { useInboxClearDaysQuery } from "@/features/quests/useQuests";
import { usePantryQuery } from "@/features/recipes/useRecipes";
import { monthBounds, shiftMonth } from "@/features/money/ui/insights";
import { buildMoneySnapshot, buildPantrySnapshot } from "./lifeSnapshot";
import { LIFE_WIDGETS, renderLifeWidget } from "./lifeRender";
import { saveLifeFetchedAt, saveMoneySnapshot, savePantrySnapshot } from "./storage";

/** Called once near the app root — pushes a fresh snapshot to every widget
 * in the suite whenever the same live data every other screen already uses
 * changes. Every widget shares one `WidgetSnapshot`; each projects only the
 * pieces its own layout needs. */
/**
 * Whether any money or pantry widget is on the home screen. Their data (two
 * months of payments, budgets, pantry) loads only then (review follow-ups);
 * a widget added later fetches its own on its first update.
 */
export function useLifeWidgetsPlaced(): boolean {
  const [placed, setPlaced] = useState(false);
  useEffect(() => {
    Promise.all(Object.values(LIFE_WIDGETS).map((name) => getWidgetInfo(name)))
      .then((lists) => setPlaced(lists.some((l) => l.length > 0)))
      .catch(() => setPlaced(false));
  }, []);
  return placed;
}

/** Keeps the money and pantry widgets in step with the app's data. Rendered only when one is placed. */
export function LifeWidgetSync(): null {
  useLifeWidgetSync();
  return null;
}

export function useWidgetSync() {
  const { data: trackables } = useTrackablesQuery();
  const { data: completions } = useCompletionsQuery();
  const { data: coinBalance } = useCoinBalanceQuery();
  const { data: level } = useLevelQuery();
  const { data: bridges } = useFreezeBridgesQuery();
  const { data: profile } = useProfileQuery();
  const { data: questClaims } = useQuestClaimsQuery();

  useEffect(() => {
    if (!trackables || !completions || coinBalance === undefined || !level || !bridges) return;

    const snapshot = buildWidgetSnapshot(
      trackables,
      completions,
      coinBalance,
      level.totalXp,
      today(),
      PERSIST_MAX_ROWS,
      profile?.displayName ?? "",
      questClaims ?? [],
      bridges
    );
    saveSnapshot(snapshot);

    requestWidgetUpdate({
      widgetName: WIDGET_NAMES.TODAY,
      renderWidget: (info) => {
        const visible = capSnapshotRows(snapshot, rowsForHeight(info.height));
        return { light: <HabitWidget snapshot={visible} />, dark: <HabitWidget snapshot={visible} dark /> };
      },
    });

    requestWidgetUpdate({
      widgetName: WIDGET_NAMES.TODAY_EXPANDED,
      renderWidget: (info) => {
        const visible = capSnapshotRows(snapshot, rowsForHeightExpanded(info.height));
        return { light: <TodayWidgetExpanded snapshot={visible} />, dark: <TodayWidgetExpanded snapshot={visible} dark /> };
      },
    });

    requestWidgetUpdate({
      widgetName: WIDGET_NAMES.COMPANION,
      renderWidget: () => ({ light: <CompanionWidget snapshot={snapshot} />, dark: <CompanionWidget snapshot={snapshot} dark /> }),
    });

    requestWidgetUpdate({
      widgetName: WIDGET_NAMES.STREAK,
      renderWidget: () => ({ light: <StreakWidget snapshot={snapshot} />, dark: <StreakWidget snapshot={snapshot} dark /> }),
    });

    requestWidgetUpdate({
      widgetName: WIDGET_NAMES.COMBO,
      renderWidget: () => ({ light: <ComboWidget snapshot={snapshot} />, dark: <ComboWidget snapshot={snapshot} dark /> }),
    });

    requestWidgetUpdate({
      widgetName: WIDGET_NAMES.QUEST,
      renderWidget: () => ({ light: <QuestWidget snapshot={snapshot} />, dark: <QuestWidget snapshot={snapshot} dark /> }),
    });
  }, [trackables, completions, coinBalance, level, bridges, profile, questClaims]);
}

const MONEY_WIDGETS = [LIFE_WIDGETS.SORT, LIFE_WIDGETS.PULSE, LIFE_WIDGETS.BUDGET] as const;

/**
 * Money and Pantry widgets (PLAN-widgets.md): rebuilt from the same queries
 * the Money and Food tabs use (shared cache, so no extra fetches once those
 * tabs have loaded), whenever that data changes. Marks the data fresh, so the
 * widgets' own background refresh skips its next fetch.
 */
function useLifeWidgetSync() {
  const todayStr = moneyToday(); // money widgets count days in India time
  const month = todayStr.slice(0, 7);
  const b = monthBounds(month);
  const pb = monthBounds(shiftMonth(month, -1));
  const { data: rows } = useRangeQuery(b.start, b.end);
  const { data: prevRows } = useRangeQuery(pb.start, pb.end);
  const { data: categories } = useCategoriesQuery();
  const { data: budgets } = useBudgetStatusQuery(b.start);
  const { data: toSort } = useInboxCountQuery();
  const { data: inboxClearDays } = useInboxClearDaysQuery();
  const { data: questClaims } = useQuestClaimsQuery();
  const { data: groceries } = usePantryQuery();

  useEffect(() => {
    if (!rows || !prevRows || !categories || !budgets || toSort === undefined || !inboxClearDays || !questClaims) return;
    const now = new Date().toISOString();
    const money = buildMoneySnapshot({ today: todayStr, now, rows, prevRows, categories, budgets, toSort, inboxClearDays, questClaims });
    saveMoneySnapshot(money);
    saveLifeFetchedAt(now);
    for (const widgetName of MONEY_WIDGETS) {
      requestWidgetUpdate({ widgetName, renderWidget: (info) => renderLifeWidget(widgetName, money, null, info.height, now)! });
    }
  }, [todayStr, rows, prevRows, categories, budgets, toSort, inboxClearDays, questClaims]);

  useEffect(() => {
    if (!groceries) return;
    const now = new Date().toISOString();
    const pantry = buildPantrySnapshot(groceries, now);
    savePantrySnapshot(pantry);
    requestWidgetUpdate({
      widgetName: LIFE_WIDGETS.PANTRY,
      renderWidget: (info) => renderLifeWidget(LIFE_WIDGETS.PANTRY, null, pantry, info.height, now)!,
    });
  }, [groceries]);
}
