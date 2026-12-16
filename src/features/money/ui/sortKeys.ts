/** What a key press on the Sort screen does. Desktop (web) only; the phone has no keyboard flow. */
export type SortKeyAction = { kind: "file"; index: number } | { kind: "transfer" } | { kind: "skip" };

/** The parts of a key event that decide the action. */
export type SortKey = { key: string; metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean; inField?: boolean };

/**
 * Maps a key to a sort action: 1–4 file into the categories shown, in order;
 * T marks a transfer; S skips. Returns null for anything else, for keys held
 * with Cmd, Ctrl or Alt (so copy and paste still work), and while typing in a
 * field. `shown` is how many category buttons are on screen.
 */
export function sortKeyAction(e: SortKey, shown: number): SortKeyAction | null {
  if (e.metaKey || e.ctrlKey || e.altKey || e.inField) return null;
  const k = e.key.toLowerCase();
  if (k === "t") return { kind: "transfer" };
  if (k === "s") return { kind: "skip" };
  if (/^[1-9]$/.test(k)) {
    const index = Number(k) - 1;
    return index < Math.min(shown, 4) ? { kind: "file", index } : null;
  }
  return null;
}
