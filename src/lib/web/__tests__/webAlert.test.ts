import { describe, expect, it, vi } from "vitest";
import { runAlert, webRedirectUrl } from "../webAlert";

const dialogs = (confirmAnswer = true) => ({ alert: vi.fn(), confirm: vi.fn(() => confirmAnswer) });

describe("runAlert — React Native alerts as browser dialogs", () => {
  it("shows a plain message with alert() and runs its one button", () => {
    const d = dialogs();
    const ok = vi.fn();
    runAlert(d, "Couldn't save", "Try again.", [{ text: "OK", onPress: ok }]);
    expect(d.alert).toHaveBeenCalledWith("Couldn't save\n\nTry again.");
    expect(ok).toHaveBeenCalled();
  });

  it("asks with confirm() when there is a cancel and an action, and runs the action only on OK", () => {
    const d = dialogs(true);
    const del = vi.fn();
    const keep = vi.fn();
    runAlert(d, "Forget Milk?", undefined, [{ text: "Keep it", style: "cancel", onPress: keep }, { text: "Forget", style: "destructive", onPress: del }]);
    expect(d.confirm).toHaveBeenCalledWith("Forget Milk?\n\n(OK = Forget)");
    expect(del).toHaveBeenCalled();
    expect(keep).not.toHaveBeenCalled();

    const no = dialogs(false);
    const del2 = vi.fn();
    const keep2 = vi.fn();
    runAlert(no, "Forget Milk?", undefined, [{ text: "Keep it", style: "cancel", onPress: keep2 }, { text: "Forget", onPress: del2 }]);
    expect(del2).not.toHaveBeenCalled();
    expect(keep2).toHaveBeenCalled();
  });

  it("with no buttons, just shows the message", () => {
    const d = dialogs();
    runAlert(d, "Saved");
    expect(d.alert).toHaveBeenCalledWith("Saved");
  });
});

describe("webRedirectUrl — where Google sends you back", () => {
  it("returns to the app's root under its base path", () => {
    expect(webRedirectUrl("https://example.github.io", "/habiteer")).toBe("https://example.github.io/habiteer/");
    expect(webRedirectUrl("http://localhost:8090", "")).toBe("http://localhost:8090/");
    expect(webRedirectUrl("http://localhost:8090", "/habiteer/")).toBe("http://localhost:8090/habiteer/");
  });
});
