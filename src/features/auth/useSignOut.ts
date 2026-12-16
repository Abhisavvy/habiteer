import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "./useAuth";
import { signOutCleanup } from "./signOutCleanup";
import { clearWidgets } from "@/features/widget/clearWidgets";
import { disableReminders } from "@/features/reminders/scheduler";

/**
 * Signs out, then clears what the last account left on the phone: the query
 * cache, the widget snapshots (and the widgets on screen), and scheduled
 * reminders. Before, sign-out cleared only the session (review batch 4).
 */
export function useSignOut(): () => Promise<void> {
  const qc = useQueryClient();
  const signOut = useAuth((s) => s.signOut);
  return async () => {
    await signOut();
    await signOutCleanup({
      clearQueries: async () => qc.clear(),
      clearWidgets,
      cancelReminders: disableReminders,
    });
  };
}
