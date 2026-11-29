CREATE TYPE "public"."character_status" AS ENUM('draft', 'pending', 'approved', 'returned');--> statement-breakpoint
CREATE TYPE "public"."sheet_state" AS ENUM('draft', 'published', 'unpublished');--> statement-breakpoint
CREATE TABLE "characters" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"channel_id" uuid NOT NULL,
	"template_id" uuid NOT NULL,
	"owner_id" uuid NOT NULL,
	"name" text NOT NULL,
	"portrait_url" text,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" character_status DEFAULT 'draft' NOT NULL,
	"review_note" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "characters_name" CHECK (char_length("characters"."name") between 1 and 60),
	CONSTRAINT "characters_portrait_https" CHECK ("characters"."portrait_url" is null or "characters"."portrait_url" like 'https://%'),
	CONSTRAINT "characters_review_note" CHECK (char_length("characters"."review_note") <= 500)
);
--> statement-breakpoint
CREATE TABLE "sheet_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"portal_id" uuid NOT NULL,
	"system" text NOT NULL,
	"name" text NOT NULL,
	"layout" jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sheet_templates_name" CHECK (char_length("sheet_templates"."name") between 1 and 60)
);
--> statement-breakpoint
CREATE TABLE "table_sheets" (
	"channel_id" uuid NOT NULL,
	"template_id" uuid NOT NULL,
	"state" "sheet_state" DEFAULT 'draft' NOT NULL,
	"published_version" integer,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "table_sheets_channel_id_template_id_pk" PRIMARY KEY("channel_id","template_id")
);
--> statement-breakpoint
ALTER TABLE "characters" ADD CONSTRAINT "characters_channel_id_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."channels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "characters" ADD CONSTRAINT "characters_template_id_sheet_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."sheet_templates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "characters" ADD CONSTRAINT "characters_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheet_templates" ADD CONSTRAINT "sheet_templates_portal_id_portals_id_fk" FOREIGN KEY ("portal_id") REFERENCES "public"."portals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheet_templates" ADD CONSTRAINT "sheet_templates_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "table_sheets" ADD CONSTRAINT "table_sheets_channel_id_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."channels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "table_sheets" ADD CONSTRAINT "table_sheets_template_id_sheet_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."sheet_templates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "characters_one_per_sheet" ON "characters" USING btree ("channel_id","template_id","owner_id");--> statement-breakpoint
CREATE INDEX "characters_owner" ON "characters" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "sheet_templates_portal" ON "sheet_templates" USING btree ("portal_id");--> statement-breakpoint
CREATE UNIQUE INDEX "table_members_one_mestre" ON "table_members" USING btree ("channel_id") WHERE "table_members"."tag" = 'mestre';