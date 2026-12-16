import { COIN_VALUE_MAX, DIFFICULTY_BASE, TASK_COIN_DISCOUNT, type Difficulty } from "./constants";

/**
 * The coin stepper's next value: current + delta, kept within 1..COIN_VALUE_MAX.
 * A value saved above the cap before the cap existed comes back inside on the next tap.
 */
export function stepCoinValue(current: number, delta: number): number {
  return Math.min(COIN_VALUE_MAX, Math.max(1, current + delta));
}

/** Default coin value for a new habit of the given difficulty (user-editable later). */
export function defaultCoinValue(difficulty: Difficulty): number {
  return DIFFICULTY_BASE[difficulty];
}

/** Flat coins for completing a one-off task: 75% of a same-effort habit base, rounded. No XP. */
export function taskCoins(difficulty: Difficulty): number {
  return Math.round(DIFFICULTY_BASE[difficulty] * TASK_COIN_DISCOUNT);
}
