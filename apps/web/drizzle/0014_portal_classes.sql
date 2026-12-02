CREATE TABLE "channel_overrides" (
	"channel_id" uuid NOT NULL,
	"class_id" uuid NOT NULL,
	"allow" integer DEFAULT 0 NOT NULL,
	"deny" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "channel_overrides_channel_id_class_id_pk" PRIMARY KEY("channel_id","class_id"),
	CONSTRAINT "channel_overrides_disjoint" CHECK (("channel_overrides"."allow" & "channel_overrides"."deny") = 0)
);
--> statement-breakpoint
CREATE TABLE "portal_classes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"portal_id" uuid NOT NULL,
	"name" text NOT NULL,
	"color" text,
	"position" integer DEFAULT 0 NOT NULL,
	"permissions" integer DEFAULT 0 NOT NULL,
	"hoist" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "portal_classes_name_length" CHECK (char_length("portal_classes"."name") between 1 and 32),
	CONSTRAINT "portal_classes_color" CHECK ("portal_classes"."color" is null or "portal_classes"."color" ~ '^#[0-9a-f]{6}$'),
	CONSTRAINT "portal_classes_permissions" CHECK ("portal_classes"."permissions" >= 0)
);
--> statement-breakpoint
CREATE TABLE "portal_member_classes" (
	"portal_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"class_id" uuid NOT NULL,
	CONSTRAINT "portal_member_classes_portal_id_user_id_class_id_pk" PRIMARY KEY("portal_id","user_id","class_id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX "portal_classes_id_portal" ON "portal_classes" USING btree ("id","portal_id");--> statement-breakpoint
ALTER TABLE "channel_overrides" ADD CONSTRAINT "channel_overrides_channel_id_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."channels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_overrides" ADD CONSTRAINT "channel_overrides_class_id_portal_classes_id_fk" FOREIGN KEY ("class_id") REFERENCES "public"."portal_classes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portal_classes" ADD CONSTRAINT "portal_classes_portal_id_portals_id_fk" FOREIGN KEY ("portal_id") REFERENCES "public"."portals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portal_member_classes" ADD CONSTRAINT "portal_member_classes_member_fk" FOREIGN KEY ("portal_id","user_id") REFERENCES "public"."portal_members"("portal_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portal_member_classes" ADD CONSTRAINT "portal_member_classes_class_fk" FOREIGN KEY ("class_id","portal_id") REFERENCES "public"."portal_classes"("id","portal_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "channel_overrides_class" ON "channel_overrides" USING btree ("class_id");--> statement-breakpoint
CREATE INDEX "portal_classes_portal" ON "portal_classes" USING btree ("portal_id","position");--> statement-breakpoint
CREATE INDEX "portal_member_classes_class" ON "portal_member_classes" USING btree ("class_id");--> statement-breakpoint
-- Every Portal gets @todos (id = the Portal's id) with the default bits
-- (DEFAULT_EVERYONE = 130816), plus Criar convites (16) when members could invite.
INSERT INTO "portal_classes" ("id", "portal_id", "name", "position", "permissions")
SELECT p."id", p."id", '@todos', 0,
       130816 | CASE WHEN p."invite_policy" = 'members' THEN 16 ELSE 0 END
FROM "portals" p;--> statement-breakpoint
-- And an Admin Class (Administrador = 1) for its admins and its owner.
INSERT INTO "portal_classes" ("portal_id", "name", "color", "position", "permissions", "hoist")
SELECT p."id", 'Admin', '#e0a43a', 0, 1, true FROM "portals" p;--> statement-breakpoint
INSERT INTO "portal_member_classes" ("portal_id", "user_id", "class_id")
SELECT m."portal_id", m."user_id", c."id"
FROM "portal_members" m
JOIN "portals" p ON p."id" = m."portal_id"
JOIN "portal_classes" c ON c."portal_id" = m."portal_id" AND c."id" <> c."portal_id" AND c."name" = 'Admin'
WHERE m."pending" = false AND (m."role" = 'admin' OR m."user_id" = p."owner_id");
