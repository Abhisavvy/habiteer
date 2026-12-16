/**
 * Pure decisions behind the recipe screen, kept out of components so they are
 * tested: what "I cooked it" should do, and what each error says.
 */

export type CookAction =
  | { kind: "complete"; trackableId: string }
  | { kind: "create_and_complete" }
  | { kind: "already_today" };

/**
 * "I cooked it" completes the person's Cook at home habit through the normal
 * completion path, so XP, coins and streaks work like any habit. If no live
 * habit is linked, the screen offers to create one from the preset first.
 * One press per recipe per day; the habit's daily quota caps the payout anyway.
 */
export function cookAction(
  prefs: { cookTrackableId: string | null },
  trackables: { id: string; archivedAt: string | null }[],
  recipeLastCookedOn: string | null,
  today: string,
): CookAction {
  if (recipeLastCookedOn === today) return { kind: "already_today" };
  const linked = prefs.cookTrackableId ? trackables.find((t) => t.id === prefs.cookTrackableId) : undefined;
  if (!linked || linked.archivedAt) return { kind: "create_and_complete" };
  return { kind: "complete", trackableId: linked.id };
}

const ERROR_COPY: Record<string, string> = {
  daily_cap: "Kitchen's closed for today. You've used all of today's recipe asks.",
  busy: "Kitchen's busy. Try again in a minute.",
  bad_answer: "Couldn't make that one. Try again.",
  model_error: "Couldn't make that one. Try again.",
  not_configured: "Recipes aren't switched on yet.",
  unauthorized: "Sign in again to get recipes.",
  bad_request: "Something in that request looks off. Check your pantry and try again.",
  network: "No connection. Check your internet and try again.",
};

/** What the screen says for a failed recipe request. */
export function recipeErrorCopy(status: string): string {
  return ERROR_COPY[status] ?? "Something went wrong. Try again.";
}
