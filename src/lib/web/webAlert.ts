/**
 * The web build's stand-ins for phone-only behaviour (desktop view, 16 Dec).
 * Pure, so the mapping is tested without a browser.
 */

export type AlertButton = { text?: string; style?: "default" | "cancel" | "destructive"; onPress?: () => void };
type Dialogs = { alert: (msg: string) => void; confirm: (msg: string) => boolean };

/**
 * React Native's Alert.alert does nothing on the web, so errors and
 * questions would vanish. This shows them as browser dialogs: one button is
 * an alert(); a cancel plus an action is a confirm() that runs the action on
 * OK and the cancel otherwise. With more choices, OK takes the first
 * non-cancel one.
 */
export function runAlert(d: Dialogs, title: string, message?: string, buttons?: AlertButton[]): void {
  const text = message ? `${title}\n\n${message}` : title;
  if (!buttons || buttons.length <= 1) {
    d.alert(text);
    buttons?.[0]?.onPress?.();
    return;
  }
  const cancel = buttons.find((b) => b.style === "cancel");
  const action = buttons.find((b) => b.style !== "cancel") ?? buttons[buttons.length - 1];
  if (d.confirm(`${text}\n\n(OK = ${action.text ?? "OK"})`)) action.onPress?.();
  else cancel?.onPress?.();
}

/** Where Google sign-in returns on the web: the app's root under its base path ("/habiteer" on GitHub Pages). */
export function webRedirectUrl(origin: string, basePath: string): string {
  const base = basePath.replace(/^\/?/, "/").replace(/\/?$/, "/");
  return `${origin}${base === "//" ? "/" : base}`;
}
