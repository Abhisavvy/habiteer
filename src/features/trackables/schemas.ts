import { z } from "zod";
import { COIN_VALUE_MAX } from "@/features/gamification/constants";

/**
 * Validates the add-trackable form (`userId` is derived in api.ts, not user
 * input). Written by hand to mirror the trackables table, not generated from
 * it: generating pulled the server's schema libraries into the app bundle
 * (review batch 5). Columns with a default or that allow null are optional,
 * as they were in the generated schema.
 */
export const insertTrackableSchema = z.object({
  kind: z.enum(["habit", "task"]),
  name: z.string().trim().min(1).max(28),
  emoji: z.string(),
  difficulty: z.enum(["easy", "medium", "hard"]),
  coinValue: z.number().int().positive().max(COIN_VALUE_MAX), // the DB CHECKs the same range
  goalType: z.enum(["build", "reduce"]).optional(),
  weekdays: z.array(z.number().int().min(0).max(6)).min(1).nullable().optional(),
  period: z.enum(["day", "week", "month"]).nullable().optional(),
  quota: z.number().int().positive().optional(),
  dueOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(), // tasks: ISO date or null (always due)
  reminderTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(), // "HH:MM" 24h or null (no reminder)
  // One line, deliberately short — this is a pre-commitment prompt, not a journal.
  // Empty input normalizes to null upstream (see TrackablePanel) so "skipped" and
  // "typed then cleared" are the same stored state.
  why: z.string().trim().max(80).nullable().optional(),
});

/** Same fields, all optional — for editing an existing trackable. */
export const updateTrackableSchema = insertTrackableSchema.partial();

export type TrackableFormValues = z.infer<typeof insertTrackableSchema>;
export type TrackableUpdateValues = z.infer<typeof updateTrackableSchema>;
