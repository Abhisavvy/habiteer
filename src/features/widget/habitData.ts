import { supabase } from "@/lib/supabase/client";
import { fetchTrackables } from "@/features/trackables/api";
import { fetchCompletions, fetchFreezeBridges, fetchWallet } from "@/features/completions/api";
import { fetchProfile } from "@/features/profile/api";
import { fetchQuestClaims } from "@/features/quests/api";
import type { ISODate } from "@/features/gamification/dates";
import { buildWidgetSnapshot, PERSIST_MAX_ROWS, type WidgetSnapshot } from "./snapshot";
import { saveSnapshot } from "./storage";

/**
 * Rebuilds the habit widgets' snapshot from the server, for a new day the app
 * hasn't been opened on yet (review batch 4). Runs in the widget's headless
 * task with the saved session, from the same queries the app uses. Returns
 * null when nobody is signed in. Throws on a network error, so the caller can
 * fall back to the stale view.
 */
export async function refreshHabitSnapshot(day: ISODate): Promise<WidgetSnapshot | null> {
  const { data } = await supabase.auth.getSession();
  if (!data.session) return null;
  const [trackables, completions, wallet, bridges, profile, questClaims] = await Promise.all([
    fetchTrackables(),
    fetchCompletions(),
    fetchWallet(),
    fetchFreezeBridges(),
    fetchProfile(),
    fetchQuestClaims(),
  ]);
  const snapshot = buildWidgetSnapshot(
    trackables,
    completions,
    wallet.coins,
    wallet.totalXp,
    day,
    PERSIST_MAX_ROWS,
    profile.displayName,
    questClaims,
    bridges,
  );
  await saveSnapshot(snapshot);
  return snapshot;
}
