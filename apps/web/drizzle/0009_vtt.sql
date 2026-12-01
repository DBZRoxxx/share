CREATE TABLE "vtt_assets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"portal_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"pathname" text NOT NULL,
	"content_type" text NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"bytes" bigint NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vtt_assets_kind" CHECK ("vtt_assets"."kind" in ('map', 'token')),
	CONSTRAINT "vtt_assets_name" CHECK (char_length("vtt_assets"."name") between 1 and 80)
);
--> statement-breakpoint
CREATE TABLE "vtt_items" (
	"id" uuid PRIMARY KEY NOT NULL,
	"scene_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"data" jsonb NOT NULL,
	"hidden" boolean DEFAULT false NOT NULL,
	"owner_id" uuid,
	"seq" bigint NOT NULL,
	"deleted" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vtt_items_kind" CHECK ("vtt_items"."kind" in ('token', 'drawing', 'template', 'wall', 'light'))
);
--> statement-breakpoint
CREATE TABLE "vtt_scenes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"channel_id" uuid NOT NULL,
	"name" text NOT NULL,
	"map_asset_id" uuid,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"grid" jsonb NOT NULL,
	"settings" jsonb NOT NULL,
	"active" boolean DEFAULT false NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"seq" bigint DEFAULT 0 NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vtt_scenes_name" CHECK (char_length("vtt_scenes"."name") between 1 and 60)
);
--> statement-breakpoint
ALTER TABLE "tables" DROP CONSTRAINT "tables_scene_https";--> statement-breakpoint
ALTER TABLE "tables" DROP CONSTRAINT "tables_foundry_url";--> statement-breakpoint
ALTER TABLE "vtt_assets" ADD CONSTRAINT "vtt_assets_portal_id_portals_id_fk" FOREIGN KEY ("portal_id") REFERENCES "public"."portals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vtt_assets" ADD CONSTRAINT "vtt_assets_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vtt_items" ADD CONSTRAINT "vtt_items_scene_id_vtt_scenes_id_fk" FOREIGN KEY ("scene_id") REFERENCES "public"."vtt_scenes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vtt_items" ADD CONSTRAINT "vtt_items_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vtt_scenes" ADD CONSTRAINT "vtt_scenes_channel_id_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."channels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vtt_scenes" ADD CONSTRAINT "vtt_scenes_map_asset_id_vtt_assets_id_fk" FOREIGN KEY ("map_asset_id") REFERENCES "public"."vtt_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vtt_scenes" ADD CONSTRAINT "vtt_scenes_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "vtt_assets_portal" ON "vtt_assets" USING btree ("portal_id","kind");--> statement-breakpoint
CREATE INDEX "vtt_items_scene_seq" ON "vtt_items" USING btree ("scene_id","seq");--> statement-breakpoint
CREATE INDEX "vtt_scenes_channel" ON "vtt_scenes" USING btree ("channel_id");--> statement-breakpoint
CREATE UNIQUE INDEX "vtt_scenes_one_active" ON "vtt_scenes" USING btree ("channel_id") WHERE "vtt_scenes"."active";