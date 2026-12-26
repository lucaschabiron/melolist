CREATE TABLE "catalog_album_credit" (
	"group_mbid" uuid PRIMARY KEY NOT NULL,
	"artists" uuid[] NOT NULL,
	"presenter" uuid,
	"producer_only" uuid[],
	"checked_at" timestamp with time zone,
	"priority" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX "album_credit_artist_idx" ON "catalog_album_credit" USING gin ("artists");--> statement-breakpoint
CREATE INDEX "album_credit_refresh_idx" ON "catalog_album_credit" USING btree ("checked_at" NULLS FIRST,"priority" DESC NULLS LAST,"group_mbid");