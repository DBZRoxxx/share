ALTER TABLE "sheet_templates" ADD COLUMN "origin" text DEFAULT 'builtin' NOT NULL;--> statement-breakpoint
ALTER TABLE "sheet_templates" ADD COLUMN "pdf" jsonb;--> statement-breakpoint
ALTER TABLE "sheet_templates" ADD COLUMN "background_paths" jsonb;--> statement-breakpoint
ALTER TABLE "sheet_templates" ADD CONSTRAINT "sheet_templates_origin" CHECK ("sheet_templates"."origin" in ('builtin', 'blank', 'pdf'));--> statement-breakpoint
UPDATE "sheet_templates" SET "origin" = 'blank' WHERE "system" = 'custom';
