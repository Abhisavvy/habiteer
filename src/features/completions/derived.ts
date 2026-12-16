import { currentStreak, periodProgress } from "@/features/gamification/streak";
import { comboMultiplier } from "@/features/gamification/combo";
import { levelInfo } from "@/features/gamification/xp";
import { daysBetween, type ISODate } from "@/features/gamification/dates";
import type { Trackable } from "@/features/trackables/api";
import type { Completion, FreezeBridge } from "./api";

export type TrackableStatus = {
  streak: number;
  isDoneToday: boolean;
  combo: number;
  periodProgress?: { completed: number; quota: number };
};

/** The days (or period starts) a freeze token bridged for one trackable. */
export function bridgedFor(trackableId: string, bridges: FreezeBridge[]): ISODate[] {
  return bridges.filter((b) => b.trackableId === trackableId).map((b) => b.bridgedOn);
}

/** Streak, done-today and combo for one trackable. Bridged days count as done, as on the server. */
export function trackableStatus(trackable: Trackable, completions: Completion[], today: ISODate, bridges: FreezeBridge[] = []): TrackableStatus {
  const dates = completions.filter((c) => c.trackableId === trackable.id).map((c) => c.completedOn);
  const isDoneToday = dates.includes(today);
  const isRecurrence = trackable.period === "week" || trackable.period === "month";
  const streak =
    trackable.kind === "habit"
      ? currentStreak(
          dates,
          {
            weekdays: trackable.weekdays ?? undefined,
            period: trackable.period ?? undefined,
            quota: trackable.quota,
            bridged: bridgedFor(trackable.id, bridges),
          },
          today
        )
      : 0;
  return {
    streak,
    isDoneToday,
    combo: comboMultiplier(streak),
    periodProgress: isRecurrence ? periodProgress(dates, trackable.period as "week" | "month", trackable.quota, today) : undefined,
  };
}

export type OverallProgress = { totalXp: number; level: number; intoLevel: number; need: number };

/** Level from the server's XP total (fn_wallet). Not from completions: those load for a bounded window. */
export function overallProgress(totalXp: number): OverallProgress {
  const { level, intoLevel, need } = levelInfo(totalXp);
  return { totalXp, level, intoLevel, need };
}

/**
 * The level a level-up is measured against: set once, from the loaded wallet.
 * Seeding it before the wallet loads read level 1, so the first completion of
 * every launch showed a fake "LEVEL N!".
 */
export function seedKnownLevel(known: number | null, loadedLevel: number | undefined): number | null {
  return known ?? loadedLevel ?? null;
}

/** A completion levelled up only when it beats a seeded level. */
export function isLevelUp(known: number | null, resultLevel: number): boolean {
  return known !== null && resultLevel > known;
}

/** Days since the most recent completion across ALL trackables — `null` for
 * an account with no completions ever (a brand-new user is not "lapsed",
 * explicit guard rather than defaulting to a number that would read as one). */
export function daysSinceLastActivity(completions: Completion[], today: ISODate): number | null {
  if (completions.length === 0) return null;
  const lastDate = completions.reduce((max, c) => (c.completedOn > max ? c.completedOn : max), completions[0].completedOn);
  return daysBetween(lastDate, today);
}
