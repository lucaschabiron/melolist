CREATE TABLE "catalog_album_metadata" (
	"album_id" uuid PRIMARY KEY NOT NULL,
	"genres" text[] DEFAULT '{}' NOT NULL,
	"cover_edition" uuid,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "catalog_album_metadata" ADD CONSTRAINT "catalog_album_metadata_album_id_release_group_id_fk" FOREIGN KEY ("album_id") REFERENCES "public"."release_group"("id") ON DELETE cascade ON UPDATE no action;