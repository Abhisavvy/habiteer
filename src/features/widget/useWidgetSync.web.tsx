/** Web build: the home-screen widget is Android-only, so there is nothing to sync. Same exports as useWidgetSync.tsx. */
export function useWidgetSync(): void {}

/** No home screen on the web, so no money widget is ever placed. */
export function useLifeWidgetsPlaced(): boolean {
  return false;
}

export function LifeWidgetSync(): null {
  return null;
}
