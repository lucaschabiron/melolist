CREATE TABLE "catalog_import" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"export_id" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"status" text NOT NULL,
	"row_counts" jsonb
);
--> statement-breakpoint
ALTER TABLE "artist" ADD COLUMN "merged_into_id" uuid;--> statement-breakpoint
ALTER TABLE "artist" ADD COLUMN "removed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "artist" ADD COLUMN "mb_last_updated" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "release" ADD COLUMN "merged_into_id" uuid;--> statement-breakpoint
ALTER TABLE "release" ADD COLUMN "removed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "release" ADD COLUMN "mb_last_updated" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "release_group" ADD COLUMN "merged_into_id" uuid;--> statement-breakpoint
ALTER TABLE "release_group" ADD COLUMN "removed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "release_group" ADD COLUMN "mb_last_updated" timestamp with time zone;