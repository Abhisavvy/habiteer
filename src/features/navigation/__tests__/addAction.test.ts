import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAddAction } from "../addAction";

describe("useAddAction — the floating + button's current action", () => {
  beforeEach(() => useAddAction.setState({ handler: null }));

  it("runs the action the focused screen registered", () => {
    const a = vi.fn();
    useAddAction.getState().setHandler(a);
    useAddAction.getState().trigger();
    expect(a).toHaveBeenCalledOnce();
  });

  it("clears the action when its own screen loses focus", () => {
    const dispose = useAddAction.getState().setHandler(() => {});
    dispose();
    expect(useAddAction.getState().handler).toBeNull();
  });

  it("keeps the new screen's action when the old screen's blur runs late (the web order)", () => {
    const a = () => {};
    const b = () => {};
    const disposeA = useAddAction.getState().setHandler(a);
    useAddAction.getState().setHandler(b);
    disposeA();
    expect(useAddAction.getState().handler).toBe(b);
  });
});
