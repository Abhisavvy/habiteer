import { create } from "zustand";

/**
 * Lets the floating "+" button in BottomHUD — which lives outside any one
 * screen — trigger whichever screen is currently focused. Each screen
 * registers its own "open add panel" callback on focus and clears it on
 * blur; screens with nothing to add (Board, Profile) simply never register
 * one, and the button hides itself when there's no handler.
 */
interface AddActionState {
  handler: (() => void) | null;
  /**
   * Registers the focused screen's action and returns its cleanup. The
   * cleanup clears the action only if it is still this screen's: on the web
   * the old tab's blur runs after the new tab's focus, and a plain clear
   * would wipe the new tab's action and hide the button.
   */
  setHandler: (fn: () => void) => () => void;
  trigger: () => void;
}

export const useAddAction = create<AddActionState>((set, get) => ({
  handler: null,
  setHandler: (fn) => {
    set({ handler: fn });
    return () => {
      if (get().handler === fn) set({ handler: null });
    };
  },
  trigger: () => get().handler?.(),
}));
