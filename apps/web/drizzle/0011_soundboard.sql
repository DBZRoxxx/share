CREATE TABLE "portal_sounds" (
	"id" uuid PRIMARY KEY NOT NULL,
	"portal_id" uuid NOT NULL,
	"name" text NOT NULL,
	"emoji" text,
	"volume" real DEFAULT 1 NOT NULL,
	"duration_ms" integer NOT NULL,
	"pathname" text NOT NULL,
	"content_type" text NOT NULL,
	"bytes" integer NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "portal_sounds_name" CHECK (char_length("portal_sounds"."name") between 1 and 32),
	CONSTRAINT "portal_sounds_emoji" CHECK ("portal_sounds"."emoji" is null or char_length("portal_sounds"."emoji") <= 32),
	CONSTRAINT "portal_sounds_volume" CHECK ("portal_sounds"."volume" between 0 and 1),
	CONSTRAINT "portal_sounds_duration" CHECK ("portal_sounds"."duration_ms" between 1 and 10000)
);
--> statement-breakpoint
ALTER TABLE "portal_sounds" ADD CONSTRAINT "portal_sounds_portal_id_portals_id_fk" FOREIGN KEY ("portal_id") REFERENCES "public"."portals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portal_sounds" ADD CONSTRAINT "portal_sounds_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "portal_sounds_portal" ON "portal_sounds" USING btree ("portal_id","created_at");