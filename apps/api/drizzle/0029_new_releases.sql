CREATE TABLE "catalog_new_release" (
	"release_group_id" uuid PRIMARY KEY NOT NULL,
	"artist_listeners" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "catalog_new_release" ADD CONSTRAINT "catalog_new_release_release_group_id_release_group_id_fk" FOREIGN KEY ("release_group_id") REFERENCES "public"."release_group"("id") ON DELETE cascade ON UPDATE no action;