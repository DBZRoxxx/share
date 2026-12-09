ALTER TABLE "voice_layouts" ADD COLUMN "borders" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "voice_layouts" ADD COLUMN "background" text;