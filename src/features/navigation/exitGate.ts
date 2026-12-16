/**
 * Lets one action through per opening of a pop-up. A pop-up's confirm runs
 * after its exit animation, so a second tap during that animation used to
 * run the action twice: two redeems, two deletes. The Modal resets the gate
 * each time it opens.
 */
export function exitGate(): { pass: () => boolean; reset: () => void } {
  let open = true;
  return {
    pass: () => {
      if (!open) return false;
      open = false;
      return true;
    },
    reset: () => {
      open = true;
    },
  };
}
