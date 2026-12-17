ALTER TABLE "album_import" ADD COLUMN "grant_id" uuid;--> statement-breakpoint
ALTER TABLE "album_import" ADD COLUMN "revision" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "album_import" ADD COLUMN "choices" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "album_import" ADD CONSTRAINT "album_import_grant_id_import_grant_id_fk" FOREIGN KEY ("grant_id") REFERENCES "public"."import_grant"("id") ON DELETE set null ON UPDATE no action;