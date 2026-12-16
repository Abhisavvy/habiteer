import { beforeEach, describe, expect, it } from "vitest";
import { useOverlays } from "../overlays";

describe("useOverlays — whether any pop-up is open, so the tab bar can step back", () => {
  beforeEach(() => useOverlays.setState({ open: 0 }));

  it("counts each open pop-up, and the disposer closes only its own", () => {
    const closeA = useOverlays.getState().push();
    const closeB = useOverlays.getState().push();
    expect(useOverlays.getState().open).toBe(2);
    closeA();
    expect(useOverlays.getState().open).toBe(1);
    closeB();
    expect(useOverlays.getState().open).toBe(0);
  });

  it("ignores a disposer called twice, so it never drops below zero", () => {
    const close = useOverlays.getState().push();
    close();
    close();
    expect(useOverlays.getState().open).toBe(0);
    const again = useOverlays.getState().push();
    expect(useOverlays.getState().open).toBe(1);
    again();
  });
});
