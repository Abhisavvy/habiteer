import { z } from "zod";

/**
 * Validates the add-reward form (`kind`/`userId`/`groupId` are derived in
 * api.ts, not user input). Written by hand, not generated from the Drizzle
 * table: that pulled the server's schema libraries into the app bundle
 * (review batch 5). The rewards table CHECKs cost > 0 as well.
 */
export const insertRewardSchema = z.object({
  name: z.string().trim().min(1).max(28),
  emoji: z.string(),
  cost: z.number().int().positive(),
});

/** Same fields, all optional — for editing an existing reward. */
export const updateRewardSchema = insertRewardSchema.partial();

export type RewardFormValues = z.infer<typeof insertRewardSchema>;
export type RewardUpdateValues = z.infer<typeof updateRewardSchema>;
