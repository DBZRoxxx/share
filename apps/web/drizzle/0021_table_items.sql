CREATE TABLE "table_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"channel_id" uuid NOT NULL,
	"name" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"image_url" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "table_items_name" CHECK (char_length("table_items"."name") between 1 and 100),
	CONSTRAINT "table_items_note" CHECK (char_length("table_items"."note") <= 1000),
	CONSTRAINT "table_items_image_https" CHECK ("table_items"."image_url" is null or "table_items"."image_url" like 'https://%')
);
--> statement-breakpoint
ALTER TABLE "table_items" ADD CONSTRAINT "table_items_channel_id_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."channels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "table_items" ADD CONSTRAINT "table_items_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "table_items_channel" ON "table_items" USING btree ("channel_id");