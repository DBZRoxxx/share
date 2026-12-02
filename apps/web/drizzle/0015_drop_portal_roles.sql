ALTER TABLE "portal_members" DROP COLUMN "role";--> statement-breakpoint
ALTER TABLE "portals" DROP COLUMN "invite_policy";--> statement-breakpoint
DROP TYPE "public"."portal_invite_policy";--> statement-breakpoint
DROP TYPE "public"."portal_role";