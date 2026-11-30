ALTER TABLE "table_members" ADD COLUMN "seat" integer;--> statement-breakpoint
ALTER TABLE "tables" ADD COLUMN "mestre_label" text DEFAULT 'Mestre' NOT NULL;--> statement-breakpoint
-- Jogadores already at a mesa get seats in the order they arrived (first 20).
UPDATE "table_members" AS m SET "seat" = r.n
FROM (
  SELECT "channel_id", "user_id", (row_number() OVER (PARTITION BY "channel_id" ORDER BY "joined_at", "user_id") - 1)::int AS n
  FROM "table_members" WHERE "tag" = 'jogador'
) AS r
WHERE m."channel_id" = r."channel_id" AND m."user_id" = r."user_id" AND r.n < 20;--> statement-breakpoint
CREATE UNIQUE INDEX "table_members_seat" ON "table_members" USING btree ("channel_id","seat") WHERE "table_members"."seat" is not null;--> statement-breakpoint
ALTER TABLE "table_members" ADD CONSTRAINT "table_members_seat_range" CHECK ("table_members"."seat" is null or "table_members"."seat" between 0 and 19);--> statement-breakpoint
ALTER TABLE "tables" ADD CONSTRAINT "tables_mestre_label" CHECK (char_length("tables"."mestre_label") between 1 and 24);