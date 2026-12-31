DROP INDEX "characters_one_per_sheet";--> statement-breakpoint
ALTER TABLE "table_members" ADD COLUMN "character_id" uuid;--> statement-breakpoint
ALTER TABLE "table_members" ADD CONSTRAINT "table_members_character_id_characters_id_fk" FOREIGN KEY ("character_id") REFERENCES "public"."characters"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "characters_channel_owner" ON "characters" USING btree ("channel_id","owner_id");--> statement-breakpoint
-- Portraits keep showing the character they show today: the last one changed.
UPDATE "table_members" m SET "character_id" = c."id"
FROM (
	SELECT DISTINCT ON ("channel_id", "owner_id") "id", "channel_id", "owner_id"
	FROM "characters"
	ORDER BY "channel_id", "owner_id", "updated_at" DESC
) c
WHERE c."channel_id" = m."channel_id" AND c."owner_id" = m."user_id" AND m."tag" = 'jogador';
