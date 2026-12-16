/**
 * Web build: browsers get no scheduled habit reminders, so every call is a
 * no-op (the phone keeps reminding). Same exports as scheduler.ts.
 */
import type { Trackable } from "@/features/trackables/api";

export const REMINDERS_ENABLED_KEY = "settings.remindersEnabled";

/** Reminders are a phone feature; the web never has them on. */
export async function remindersEnabled(): Promise<boolean> {
  return false;
}

/** No-op on the web. */
export async function setRemindersEnabled(_on: boolean): Promise<void> {}

/** No-op on the web: there is nothing to grant. */
export async function requestReminderPermission(): Promise<boolean> {
  return false;
}

/** No-op on the web. */
export async function disableReminders(): Promise<void> {}

/** No-op on the web. */
export async function syncReminders(_trackables: Trackable[]): Promise<void> {}
