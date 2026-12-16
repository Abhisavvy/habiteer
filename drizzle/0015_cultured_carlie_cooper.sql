CREATE TABLE "grocery_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"source" text DEFAULT 'zepto' NOT NULL,
	"order_ref" text NOT NULL,
	"line_no" integer NOT NULL,
	"ordered_on" date NOT NULL,
	"product" text NOT NULL,
	"pack" text NOT NULL,
	"units" integer NOT NULL,
	"quantity" numeric(10, 2),
	"unit" text,
	"price_paise" integer NOT NULL,
	"status" text DEFAULT 'inbox' NOT NULL,
	"item_name" text,
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "grocery_lines_user_id_source_order_ref_line_no_unique" UNIQUE("user_id","source","order_ref","line_no")
);
--> statement-breakpoint
CREATE TABLE "grocery_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"product_key" text NOT NULL,
	"item_name" text,
	"not_food" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "grocery_rules_user_id_product_key_unique" UNIQUE("user_id","product_key")
);
--> statement-breakpoint
ALTER TABLE "pantry_items" ADD COLUMN "quantity" numeric(10, 2);--> statement-breakpoint
ALTER TABLE "pantry_items" ADD COLUMN "unit" text;--> statement-breakpoint
ALTER TABLE "pantry_items" ADD COLUMN "in_stock" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "grocery_lines" ADD CONSTRAINT "grocery_lines_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grocery_rules" ADD CONSTRAINT "grocery_rules_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;