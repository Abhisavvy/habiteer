CREATE TABLE "freeze_bridges" (
	"trackable_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"bridged_on" date NOT NULL,
	"completion_id" uuid NOT NULL,
	CONSTRAINT "freeze_bridges_trackable_id_bridged_on_pk" PRIMARY KEY("trackable_id","bridged_on")
);
--> statement-breakpoint
ALTER TABLE "freeze_bridges" ADD CONSTRAINT "freeze_bridges_trackable_id_trackables_id_fk" FOREIGN KEY ("trackable_id") REFERENCES "public"."trackables"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "freeze_bridges" ADD CONSTRAINT "freeze_bridges_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "freeze_bridges" ADD CONSTRAINT "freeze_bridges_completion_id_completions_id_fk" FOREIGN KEY ("completion_id") REFERENCES "public"."completions"("id") ON DELETE cascade ON UPDATE no action;