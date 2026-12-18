CREATE TABLE "catalog_audience" (
	"kind" text NOT NULL,
	"mbid" uuid NOT NULL,
	"listeners" integer NOT NULL,
	"score" real NOT NULL,
	"measured_at" timestamp with time zone DEFAULT now() NOT NULL,
	"attempted_at" timestamp with time zone,
	CONSTRAINT "catalog_audience_kind_mbid_pk" PRIMARY KEY("kind","mbid")
);
--> statement-breakpoint
CREATE INDEX "release_track_title_prefix_idx" ON "release_track" USING btree (lower("title") COLLATE "C");