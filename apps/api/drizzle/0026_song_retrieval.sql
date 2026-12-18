DROP INDEX "release_track_title_prefix_idx";--> statement-breakpoint
CREATE INDEX "release_track_folded_prefix_idx" ON "release_track" USING btree (immutable_unaccent(lower("title")) COLLATE "C");--> statement-breakpoint
CREATE INDEX "release_track_title_trgm_idx" ON "release_track" USING gin (immutable_unaccent(lower("title")) gin_trgm_ops);