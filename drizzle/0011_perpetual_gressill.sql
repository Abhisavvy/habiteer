CREATE TABLE "pantry_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"name_key" text NOT NULL,
	"source" text DEFAULT 'manual' NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now(),
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "pantry_items_user_id_name_key_unique" UNIQUE("user_id","name_key")
);
--> statement-breakpoint
CREATE TABLE "recipe_prefs" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"diet" text NOT NULL,
	"spice" text DEFAULT 'medium' NOT NULL,
	"servings" integer DEFAULT 2 NOT NULL,
	"cook_trackable_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "recipe_usage" (
	"user_id" uuid NOT NULL,
	"day" date NOT NULL,
	"calls" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "recipe_usage_user_id_day_unique" UNIQUE("user_id","day")
);
--> statement-breakpoint
CREATE TABLE "recipes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"title" text NOT NULL,
	"cuisine" text NOT NULL,
	"minutes" integer NOT NULL,
	"body" jsonb NOT NULL,
	"rating" integer DEFAULT 0 NOT NULL,
	"cooked_count" integer DEFAULT 0 NOT NULL,
	"last_cooked_on" date,
	"created_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "filed_by" text;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "filed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "pantry_items" ADD CONSTRAINT "pantry_items_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_prefs" ADD CONSTRAINT "recipe_prefs_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_prefs" ADD CONSTRAINT "recipe_prefs_cook_trackable_id_trackables_id_fk" FOREIGN KEY ("cook_trackable_id") REFERENCES "public"."trackables"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_usage" ADD CONSTRAINT "recipe_usage_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;