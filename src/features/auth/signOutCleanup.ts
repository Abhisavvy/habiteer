/** The steps that wipe the last account from the phone. Injected, so the order and the error handling are tested without a device. */
export type SignOutSteps = {
  /** Drop every cached query, so the next account never sees the last one's habits, coins or payments. */
  clearQueries: () => Promise<void>;
  /** Delete the widget snapshots and redraw the home-screen widgets empty. */
  clearWidgets: () => Promise<void>;
  /** Cancel scheduled habit reminders. */
  cancelReminders: () => Promise<void>;
};

/**
 * Runs every step even when one fails, and returns the names of the steps
 * that failed. Signing out has already happened by now, so a half-done
 * cleanup must not stop the rest.
 */
export async function signOutCleanup(steps: SignOutSteps): Promise<(keyof SignOutSteps)[]> {
  const failures: (keyof SignOutSteps)[] = [];
  for (const name of Object.keys(steps) as (keyof SignOutSteps)[]) {
    try {
      await steps[name]();
    } catch (err) {
      console.warn(`[sign-out] ${name} failed:`, err);
      failures.push(name);
    }
  }
  return failures;
}
