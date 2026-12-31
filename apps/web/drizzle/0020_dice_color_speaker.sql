ALTER TABLE "table_members" ADD COLUMN "dice_color" text;--> statement-breakpoint
ALTER TABLE "table_members" ADD CONSTRAINT "table_members_dice_color" CHECK ("table_members"."dice_color" is null or "table_members"."dice_color" ~ '^#[0-9a-f]{6}$');--> statement-breakpoint
-- The Mestre speaks as a character only by choosing it from now on.
UPDATE "table_members" SET "character_id" = NULL WHERE "tag" = 'mestre' AND "character_id" IS NOT NULL;
