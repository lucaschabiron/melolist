CREATE TABLE "chart_recording" (
	"recording_id" uuid PRIMARY KEY NOT NULL,
	"album_mbid" uuid NOT NULL,
	"artist_mbid" uuid NOT NULL,
	"artist" text NOT NULL,
	"album" text NOT NULL,
	"title" text NOT NULL,
	"issued" date
);
--> statement-breakpoint
ALTER TABLE "chart_recording" ADD CONSTRAINT "chart_recording_recording_id_recording_id_fk" FOREIGN KEY ("recording_id") REFERENCES "public"."recording"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chart_recording_title_trgm_idx" ON "chart_recording" USING gin (immutable_unaccent(lower("title")) gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "chart_recording_artist_idx" ON "chart_recording" USING btree ("artist_mbid");