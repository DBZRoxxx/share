CREATE TYPE "public"."rsvp_answer" AS ENUM('yes', 'no');--> statement-breakpoint
CREATE TYPE "public"."table_tag" AS ENUM('mestre', 'jogador', 'espectador');--> statement-breakpoint
ALTER TYPE "public"."channel_kind" ADD VALUE 'table';--> statement-breakpoint
CREATE TABLE "table_members" (
	"channel_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"tag" "table_tag" DEFAULT 'espectador' NOT NULL,
	"admin" boolean DEFAULT false NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "table_members_channel_id_user_id_pk" PRIMARY KEY("channel_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "table_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"channel_id" uuid NOT NULL,
	"from_id" uuid NOT NULL,
	"to_ids" uuid[] NOT NULL,
	"text" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "table_notes_length" CHECK (char_length("table_notes"."text") between 1 and 500)
);
--> statement-breakpoint
CREATE TABLE "table_rsvps" (
	"channel_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"answer" "rsvp_answer" NOT NULL,
	"session_at" timestamp with time zone NOT NULL,
	CONSTRAINT "table_rsvps_channel_id_user_id_pk" PRIMARY KEY("channel_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "tables" (
	"channel_id" uuid PRIMARY KEY NOT NULL,
	"systems" text[] NOT NULL,
	"scene_url" text,
	"scene_caption" text DEFAULT '' NOT NULL,
	"session_number" integer DEFAULT 0 NOT NULL,
	"session_started_at" timestamp with time zone,
	"next_session_at" timestamp with time zone,
	"next_session_note" text DEFAULT '' NOT NULL,
	CONSTRAINT "tables_scene_https" CHECK ("tables"."scene_url" is null or "tables"."scene_url" like 'https://%'),
	CONSTRAINT "tables_systems" CHECK (cardinality("tables"."systems") between 1 and 10)
);
--> statement-breakpoint
ALTER TABLE "channels" DROP CONSTRAINT "channels_room_kind";--> statement-breakpoint
ALTER TABLE "table_members" ADD CONSTRAINT "table_members_channel_id_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."channels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "table_members" ADD CONSTRAINT "table_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "table_notes" ADD CONSTRAINT "table_notes_channel_id_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."channels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "table_notes" ADD CONSTRAINT "table_notes_from_id_users_id_fk" FOREIGN KEY ("from_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "table_rsvps" ADD CONSTRAINT "table_rsvps_channel_id_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."channels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "table_rsvps" ADD CONSTRAINT "table_rsvps_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tables" ADD CONSTRAINT "tables_channel_id_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."channels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "table_members_user" ON "table_members" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "table_notes_channel" ON "table_notes" USING btree ("channel_id","created_at");--> statement-breakpoint
ALTER TABLE "channels" ADD CONSTRAINT "channels_room_kind" CHECK (("channels"."kind"::text in ('voice', 'dm', 'table')) = ("channels"."room_id" is not null));