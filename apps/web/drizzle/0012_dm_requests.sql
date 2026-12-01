CREATE TYPE "public"."dm_state" AS ENUM('accepted', 'request', 'ignored');--> statement-breakpoint
ALTER TABLE "dm_threads" ADD COLUMN "low_state" "dm_state" DEFAULT 'accepted' NOT NULL;--> statement-breakpoint
ALTER TABLE "dm_threads" ADD COLUMN "high_state" "dm_state" DEFAULT 'accepted' NOT NULL;