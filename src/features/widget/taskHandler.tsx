import { requestWidgetUpdate, type WidgetTaskHandlerProps } from "react-native-android-widget";
import { siblingsToRedraw } from "./widgetGroups";
import { HabitWidget } from "./HabitWidget";
import { TodayWidgetExpanded } from "./TodayWidgetExpanded";
import { CompanionWidget } from "./CompanionWidget";
import { StreakWidget } from "./StreakWidget";
import { ComboWidget } from "./ComboWidget";
import { QuestWidget } from "./QuestWidget";
import { loadSnapshot, saveSnapshot } from "./storage";
import { capSnapshotRows, isStaleSnapshot, rowsForHeight, rowsForHeightExpanded, staleView, type WidgetSnapshot } from "./snapshot";
import { refreshHabitSnapshot } from "./habitData";
import { today } from "@/features/trackables/today";
import { completeTrackable } from "@/features/completions/api";
import { markRanOut } from "@/features/recipes/api";
import { isLifeWidget, LIFE_WIDGETS, renderLifeWidget } from "./lifeRender";
import { ranOutLocally, shouldRefetch } from "./lifeSnapshot";
import { refreshLifeSnapshots } from "./lifeData";
import { RAN_OUT_ACTION } from "./PantryWidget";
import { loadLifeFetchedAt, loadMoneySnapshot, loadPantrySnapshot, savePantrySnapshot } from "./storage";

/** The suite (P2 "07 Widget suite"): the widget types the user picks from
 * when adding a Habiteer widget, all registered in app.config.ts and all
 * rendered from the same shared `WidgetSnapshot`. STREAK is off the current
 * mock (it dropped that widget in favor of COMBO/QUEST) but stays
 * registered — removing it would orphan any instance already placed on a
 * home screen, since there's no way to programmatically clean that up. */
export const WIDGET_NAMES = {
  TODAY: "HabitWidget",
  TODAY_EXPANDED: "TodayWidgetExpanded",
  COMPANION: "CompanionWidget",
  STREAK: "StreakWidget",
  COMBO: "ComboWidget",
  QUEST: "QuestWidget",
} as const;
type WidgetName = (typeof WIDGET_NAMES)[keyof typeof WIDGET_NAMES];

const EMPTY_SNAPSHOT: WidgetSnapshot = {
  day: null,
  items: [],
  coinBalance: 0,
  topStreak: 0,
  moreCount: 0,
  doneToday: 0,
  totalDue: 0,
  level: 1,
  intoLevel: 0,
  need: 1,
  displayName: "",
  featuredQuest: null,
};

/** Only the two Today variants are list-based and need row-capping to the
 * widget's actual current height; Companion/Streak show fixed content. */
function renderForWidget(name: string, snapshot: WidgetSnapshot, heightDp: number) {
  switch (name) {
    case WIDGET_NAMES.TODAY: {
      const visible = capSnapshotRows(snapshot, rowsForHeight(heightDp));
      return { light: <HabitWidget snapshot={visible} />, dark: <HabitWidget snapshot={visible} dark /> };
    }
    case WIDGET_NAMES.TODAY_EXPANDED: {
      const visible = capSnapshotRows(snapshot, rowsForHeightExpanded(heightDp));
      return { light: <TodayWidgetExpanded snapshot={visible} />, dark: <TodayWidgetExpanded snapshot={visible} dark /> };
    }
    case WIDGET_NAMES.COMPANION:
      return { light: <CompanionWidget snapshot={snapshot} />, dark: <CompanionWidget snapshot={snapshot} dark /> };
    case WIDGET_NAMES.STREAK:
      return { light: <StreakWidget snapshot={snapshot} />, dark: <StreakWidget snapshot={snapshot} dark /> };
    case WIDGET_NAMES.COMBO:
      return { light: <ComboWidget snapshot={snapshot} />, dark: <ComboWidget snapshot={snapshot} dark /> };
    case WIDGET_NAMES.QUEST:
      return { light: <QuestWidget snapshot={snapshot} />, dark: <QuestWidget snapshot={snapshot} dark /> };
    default:
      return null;
  }
}

const KNOWN_NAMES: readonly string[] = Object.values(WIDGET_NAMES);

/** Every widget type the app registers: the habit suite and the money and food widgets. */
export const ALL_WIDGET_NAMES: string[] = [...Object.values(WIDGET_NAMES), ...Object.values(LIFE_WIDGETS)];

/** A widget's signed-out look: no data, an "Open Habiteer" prompt. Used by sign-out to redraw at once. */
export function renderSignedOut(name: string, heightDp: number) {
  if (isLifeWidget(name)) return renderLifeWidget(name, null, null, heightDp, new Date().toISOString());
  return renderForWidget(name, staleView(EMPTY_SNAPSHOT), heightDp);
}

/**
 * Today's habit snapshot: the stored one if it was built for today; else one
 * rebuilt from the server (the app may not have been opened since midnight
 * UTC); else, offline or signed out, the stale view, which offers no rows to
 * tap. Before, yesterday's list showed as today's, and a tap completed it for
 * the new day (review batch 4).
 */
async function currentSnapshot(): Promise<WidgetSnapshot> {
  const stored = (await loadSnapshot()) ?? EMPTY_SNAPSHOT;
  const day = today();
  if (!isStaleSnapshot(stored, day)) return stored;
  try {
    const fresh = await refreshHabitSnapshot(day);
    if (fresh) return fresh;
  } catch (err) {
    console.warn("[widget] habit refresh failed, showing the stale view:", err);
  }
  return staleView(stored);
}

/**
 * Money and Food widgets: draw from the stored snapshots, refetching first
 * when the last fetch is 10 minutes old (payments arrive on the server, not
 * the phone). A failed fetch keeps the last snapshot, and Month pulse then
 * shows its "as of" time.
 */
async function renderLife(props: WidgetTaskHandlerProps) {
  const now = new Date().toISOString();
  let money = await loadMoneySnapshot();
  let pantry = await loadPantrySnapshot();
  if (shouldRefetch(await loadLifeFetchedAt(), now)) {
    try {
      const fresh = await refreshLifeSnapshots(now);
      if (fresh) ({ money, pantry } = fresh);
    } catch (err) {
      console.warn("[widget] money/pantry refresh failed, drawing the last snapshot:", err);
    }
  }
  const rendered = renderLifeWidget(props.widgetInfo.widgetName, money, pantry, props.widgetInfo.height, now);
  if (rendered) props.renderWidget(rendered);
  if (props.widgetAction === "WIDGET_UPDATE") {
    for (const widgetName of siblingsToRedraw(props.widgetInfo.widgetName)) {
      await requestWidgetUpdate({ widgetName, renderWidget: (info) => renderLifeWidget(widgetName, money, pantry, info.height, now)! });
    }
  }
}

/** Pantry's ✕: drop the item from the widget at once, then tell the server (best effort, like the habit tap). */
async function ranOutFromWidget(props: WidgetTaskHandlerProps, id: string) {
  const stored = await loadPantrySnapshot();
  if (stored) {
    const next = ranOutLocally(stored, id);
    await savePantrySnapshot(next);
    const rendered = renderLifeWidget(props.widgetInfo.widgetName, null, next, props.widgetInfo.height, new Date().toISOString());
    if (rendered) props.renderWidget(rendered);
  }
  try {
    await markRanOut(id);
  } catch (err) {
    console.warn("[widget] markRanOut failed, leaving optimistic state:", err);
  }
}

/**
 * Runs in a headless JS context that can't assume the app's in-memory state
 * exists (e.g. after a phone reboot, before the app has opened this session)
 * — reads the last snapshot the live app persisted instead. One shared
 * snapshot backs every widget in the suite; each render function above only
 * projects the pieces its own layout needs.
 */
export const widgetTaskHandler = async (props: WidgetTaskHandlerProps) => {
  const name = props.widgetInfo.widgetName;
  if (isLifeWidget(name)) {
    if (props.widgetAction === "WIDGET_ADDED" || props.widgetAction === "WIDGET_UPDATE" || props.widgetAction === "WIDGET_RESIZED") {
      await renderLife(props);
    } else if (props.widgetAction === "WIDGET_CLICK" && props.clickAction === RAN_OUT_ACTION) {
      const id = props.clickActionData?.id as string | undefined;
      if (id) await ranOutFromWidget(props, id);
    }
    return;
  }
  if (!KNOWN_NAMES.includes(name)) return;

  switch (props.widgetAction) {
    case "WIDGET_ADDED":
    case "WIDGET_UPDATE":
    case "WIDGET_RESIZED": {
      const current = await currentSnapshot();
      const rendered = renderForWidget(name, current, props.widgetInfo.height);
      if (rendered) props.renderWidget(rendered);
      // A refresher's periodic update redraws the rest of the habit widgets from the same snapshot.
      if (props.widgetAction === "WIDGET_UPDATE") {
        for (const widgetName of siblingsToRedraw(name)) {
          await requestWidgetUpdate({ widgetName, renderWidget: (info) => renderForWidget(widgetName, current, info.height)! });
        }
      }
      break;
    }

    case "WIDGET_CLICK": {
      // Only the two Today variants have per-row click targets (see their
      // own clickAction wiring) — Companion/Streak/Combo/Quest only set the
      // root OPEN_APP, a "special value" the library handles natively
      // without ever invoking this handler, so this branch never fires
      // for them.
      const id = props.clickActionData?.id as string | undefined;
      if (!id) break;

      const stored = (await loadSnapshot()) ?? EMPTY_SNAPSHOT;
      // A row from an earlier day's list: don't complete it for today. Show
      // today's list instead, so the next tap is on a real row.
      if (isStaleSnapshot(stored, today())) {
        const current = await currentSnapshot();
        const fresh = renderForWidget(name, current, props.widgetInfo.height);
        if (fresh) props.renderWidget(fresh);
        break;
      }

      // Optimistic: flip it locally and re-render immediately — the "one tap
      // from the home screen" this whole feature exists for.
      const optimistic: WidgetSnapshot = {
        ...stored,
        items: stored.items.map((item) => (item.id === id ? { ...item, isDone: true } : item)),
      };
      await saveSnapshot(optimistic);
      const rendered = renderForWidget(name, optimistic, props.widgetInfo.height);
      if (rendered) props.renderWidget(rendered);

      // Best-effort sync (confirmed with user): leave the optimistic state on
      // failure rather than a full retry queue — reconciles next time the
      // real app opens and refetches the true server state.
      try {
        await completeTrackable(id);
      } catch (err) {
        console.warn("[widget] completeTrackable failed, leaving optimistic state:", err);
      }
      break;
    }

    case "WIDGET_DELETED":
    default:
      break;
  }
};

export type { WidgetName };
