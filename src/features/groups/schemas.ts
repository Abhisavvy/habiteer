import { z } from "zod";

/** Validates the create-group form (`inviteCode`/`createdBy` are derived in api.ts, not user input). Hand-written, to keep Drizzle out of the app bundle. */
export const insertGroupSchema = z.object({
  name: z.string().trim().min(1).max(40),
});

export type GroupFormValues = z.infer<typeof insertGroupSchema>;
