CREATE TABLE "channel_member_overrides" (
	"channel_id" uuid NOT NULL,
	"portal_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"allow" integer DEFAULT 0 NOT NULL,
	"deny" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "channel_member_overrides_channel_id_user_id_pk" PRIMARY KEY("channel_id","user_id"),
	CONSTRAINT "channel_member_overrides_disjoint" CHECK (("channel_member_overrides"."allow" & "channel_member_overrides"."deny") = 0)
);
--> statement-breakpoint
CREATE TABLE "portal_bans" (
	"portal_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"banned_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "portal_bans_portal_id_user_id_pk" PRIMARY KEY("portal_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "channel_member_overrides" ADD CONSTRAINT "channel_member_overrides_channel_id_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."channels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_member_overrides" ADD CONSTRAINT "channel_member_overrides_member_fk" FOREIGN KEY ("portal_id","user_id") REFERENCES "public"."portal_members"("portal_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portal_bans" ADD CONSTRAINT "portal_bans_portal_id_portals_id_fk" FOREIGN KEY ("portal_id") REFERENCES "public"."portals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portal_bans" ADD CONSTRAINT "portal_bans_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portal_bans" ADD CONSTRAINT "portal_bans_banned_by_users_id_fk" FOREIGN KEY ("banned_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "channel_member_overrides_member" ON "channel_member_overrides" USING btree ("portal_id","user_id");