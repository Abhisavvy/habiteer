import { create } from "zustand";

/**
 * How many pop-ups (Modal) are open (PLAN-ui-consistency.md §6). The tab bar
 * and its "+" live outside each screen, so a screen's pop-up can't cover them;
 * they read this and dim and stop taking taps while it is above zero.
 */
interface OverlaysState {
  open: number;
  /** Marks one pop-up open and returns its disposer. Calling the disposer again does nothing. */
  push: () => () => void;
}

export const useOverlays = create<OverlaysState>((set) => ({
  open: 0,
  push: () => {
    set((s) => ({ open: s.open + 1 }));
    let done = false;
    return () => {
      if (done) return;
      done = true;
      set((s) => ({ open: Math.max(0, s.open - 1) }));
    };
  },
}));
