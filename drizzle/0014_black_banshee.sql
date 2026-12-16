ALTER TABLE "payee_rules" DROP CONSTRAINT "payee_rules_user_id_match_key_unique";--> statement-breakpoint
ALTER TABLE "payee_rules" ADD COLUMN "applies_to" text DEFAULT 'any' NOT NULL;--> statement-breakpoint
ALTER TABLE "payee_rules" ADD CONSTRAINT "payee_rules_user_id_match_key_applies_to_unique" UNIQUE("user_id","match_key","applies_to");