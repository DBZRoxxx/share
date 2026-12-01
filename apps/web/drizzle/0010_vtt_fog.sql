CREATE TABLE "vtt_fog" (
	"scene_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"image" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vtt_fog_scene_id_user_id_pk" PRIMARY KEY("scene_id","user_id"),
	CONSTRAINT "vtt_fog_image" CHECK (char_length("vtt_fog"."image") <= 2000000)
);
--> statement-breakpoint
ALTER TABLE "vtt_fog" ADD CONSTRAINT "vtt_fog_scene_id_vtt_scenes_id_fk" FOREIGN KEY ("scene_id") REFERENCES "public"."vtt_scenes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vtt_fog" ADD CONSTRAINT "vtt_fog_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;