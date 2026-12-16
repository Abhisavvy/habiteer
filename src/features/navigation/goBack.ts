/**
 * What the back button needs from the router (expo-router's `router` fits).
 * Method syntax on purpose, so typed routes' `Href` still fits `string`.
 */
export interface BackNav {
  canGoBack(): boolean;
  back(): void;
  replace(to: string): void;
}

/**
 * Goes back, or, when nothing is behind this screen (it was opened from a
 * widget, a link or a web refresh), goes to its parent screen instead, so the
 * back button never does nothing. `fallback` defaults to Today ("/").
 */
export function goBack(fallback: string | undefined, nav: BackNav): void {
  if (nav.canGoBack()) nav.back();
  else nav.replace(fallback ?? "/");
}
