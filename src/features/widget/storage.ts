import AsyncStorage from "@react-native-async-storage/async-storage";
import type { WidgetSnapshot } from "./snapshot";
import type { MoneyWidgetSnapshot, PantryWidgetSnapshot } from "./lifeSnapshot";

const KEY = "habiteer:widget-snapshot";

export async function saveSnapshot(snapshot: WidgetSnapshot): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify(snapshot));
}

/** Null if the widget has never been synced yet (e.g. fresh install, before first app open). */
export async function loadSnapshot(): Promise<WidgetSnapshot | null> {
  const raw = await AsyncStorage.getItem(KEY);
  return raw ? JSON.parse(raw) : null;
}

const MONEY_KEY = "habiteer:widget-money";
const PANTRY_KEY = "habiteer:widget-pantry";
const LAST_FETCH_KEY = "habiteer:widget-life-fetched";

async function load<T>(key: string): Promise<T | null> {
  const raw = await AsyncStorage.getItem(key);
  return raw ? (JSON.parse(raw) as T) : null;
}

/** The Money widgets' last snapshot (Sort the loot, Month pulse, Budget watch). */
export const saveMoneySnapshot = (s: MoneyWidgetSnapshot) => AsyncStorage.setItem(MONEY_KEY, JSON.stringify(s));
export const loadMoneySnapshot = () => load<MoneyWidgetSnapshot>(MONEY_KEY);

/** The Pantry widget's last snapshot. */
export const savePantrySnapshot = (s: PantryWidgetSnapshot) => AsyncStorage.setItem(PANTRY_KEY, JSON.stringify(s));
export const loadPantrySnapshot = () => load<PantryWidgetSnapshot>(PANTRY_KEY);

/** Sign-out: forget every widget snapshot, so nothing of the last account is drawn again. */
export const clearAllSnapshots = () => AsyncStorage.multiRemove([KEY, MONEY_KEY, PANTRY_KEY, LAST_FETCH_KEY]);

/** When the money and pantry data was last fetched or built (ISO), for shouldRefetch. */
export const saveLifeFetchedAt = (iso: string) => AsyncStorage.setItem(LAST_FETCH_KEY, iso);
export const loadLifeFetchedAt = () => AsyncStorage.getItem(LAST_FETCH_KEY);
