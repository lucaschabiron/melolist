SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE "recording" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"song_id" uuid,
	"title" text,
	"length_ms" integer
);
--> statement-breakpoint
CREATE TABLE "song" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "catalog_identifier" (
	"provider" text NOT NULL,
	"kind" text NOT NULL,
	"external_id" text NOT NULL,
	"artist_id" uuid,
	"album_id" uuid,
	"edition_id" uuid,
	"recording_id" uuid,
	"song_id" uuid,
	CONSTRAINT "catalog_identifier_provider_kind_external_id_pk" PRIMARY KEY("provider","kind","external_id"),
	CONSTRAINT "catalog_identifier_target" CHECK (num_nonnulls(artist_id, album_id, edition_id, recording_id, song_id) = 1 AND
      CASE kind WHEN 'artist' THEN artist_id IS NOT NULL WHEN 'album' THEN album_id IS NOT NULL
       WHEN 'edition' THEN edition_id IS NOT NULL WHEN 'song' THEN song_id IS NOT NULL
       WHEN 'recording' THEN recording_id IS NOT NULL WHEN 'track' THEN recording_id IS NOT NULL ELSE false END)
);
--> statement-breakpoint
-- Drizzle runs this migration in a transaction. The compact snapshot is
-- read-only input to hydration. Only materialized catalog rows are migrated.
LOCK TABLE artist, release_group, "release", release_track, user_track_rating IN SHARE ROW EXCLUSIVE MODE;
--> statement-breakpoint
ALTER TABLE "user_track_rating" ALTER COLUMN "recording_mbid" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "release" ALTER COLUMN "musicbrainz_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "user_track_rating" ADD COLUMN "recording_id" uuid;--> statement-breakpoint
ALTER TABLE "release_track" ADD COLUMN "recording_id" uuid;--> statement-breakpoint
CREATE TEMP TABLE rating_before ON COMMIT DROP AS
SELECT id,user_id,recording_mbid,rating,created_at,updated_at FROM user_track_rating;
--> statement-breakpoint
INSERT INTO catalog_identifier (provider,kind,external_id,artist_id)
 SELECT 'musicbrainz','artist',musicbrainz_id::text,id FROM artist WHERE musicbrainz_id IS NOT NULL;
--> statement-breakpoint
INSERT INTO catalog_identifier (provider,kind,external_id,album_id)
 SELECT 'musicbrainz','album',musicbrainz_id::text,id FROM release_group WHERE musicbrainz_id IS NOT NULL;
--> statement-breakpoint
INSERT INTO catalog_identifier (provider,kind,external_id,edition_id)
 SELECT 'musicbrainz','edition',musicbrainz_id::text,id FROM "release" WHERE musicbrainz_id IS NOT NULL;
--> statement-breakpoint
-- Preserve even ratings whose last appearance has disappeared. A track
-- identifier is only a fallback in the absence of a recording identifier.
CREATE TEMP TABLE recording_seed ON COMMIT DROP AS
SELECT gen_random_uuid() AS id, kind, key, title, length_ms FROM (
    SELECT DISTINCT ON (kind, key) kind,key,title,length_ms FROM (
        SELECT CASE WHEN recording_mbid IS NOT NULL THEN 'recording'
                    WHEN musicbrainz_id IS NOT NULL THEN 'track' ELSE 'unlinked' END AS kind,
               coalesce(recording_mbid,musicbrainz_id,id) AS key,title,length_ms
        FROM release_track
        UNION ALL SELECT 'recording',recording_mbid,NULL,NULL FROM user_track_rating
    ) candidates ORDER BY kind,key,title IS NULL,length_ms IS NULL,title,length_ms
) chosen;
--> statement-breakpoint
INSERT INTO recording(id,title,length_ms) SELECT id,title,length_ms FROM recording_seed;
--> statement-breakpoint
INSERT INTO catalog_identifier(provider,kind,external_id,recording_id)
 SELECT 'musicbrainz',kind,key::text,id FROM recording_seed WHERE kind <> 'unlinked';
--> statement-breakpoint
UPDATE release_track t SET recording_id=s.id FROM recording_seed s
 WHERE s.key=coalesce(t.recording_mbid,t.musicbrainz_id,t.id)
 AND s.kind=CASE WHEN t.recording_mbid IS NOT NULL THEN 'recording'
                 WHEN t.musicbrainz_id IS NOT NULL THEN 'track' ELSE 'unlinked' END;
--> statement-breakpoint
UPDATE user_track_rating r SET recording_id=s.id FROM recording_seed s
 WHERE s.kind='recording' AND s.key=r.recording_mbid;
--> statement-breakpoint
DO $$
BEGIN
 IF EXISTS (
    SELECT * FROM rating_before EXCEPT
    SELECT r.id,r.user_id,c.external_id::uuid,r.rating,r.created_at,r.updated_at
    FROM user_track_rating r JOIN catalog_identifier c ON c.recording_id=r.recording_id
    WHERE c.provider='musicbrainz' AND c.kind='recording'
 ) OR (SELECT count(*) FROM rating_before) <> (SELECT count(*) FROM user_track_rating)
 THEN RAISE EXCEPTION 'Catalog migration changed rating history'; END IF;
END $$;
--> statement-breakpoint
ALTER TABLE release_track ALTER COLUMN recording_id SET NOT NULL;
--> statement-breakpoint
ALTER TABLE user_track_rating ALTER COLUMN recording_id SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "recording" ADD CONSTRAINT "recording_song_id_song_id_fk" FOREIGN KEY ("song_id") REFERENCES "public"."song"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog_identifier" ADD CONSTRAINT "catalog_identifier_artist_id_artist_id_fk" FOREIGN KEY ("artist_id") REFERENCES "public"."artist"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog_identifier" ADD CONSTRAINT "catalog_identifier_album_id_release_group_id_fk" FOREIGN KEY ("album_id") REFERENCES "public"."release_group"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog_identifier" ADD CONSTRAINT "catalog_identifier_edition_id_release_id_fk" FOREIGN KEY ("edition_id") REFERENCES "public"."release"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog_identifier" ADD CONSTRAINT "catalog_identifier_recording_id_recording_id_fk" FOREIGN KEY ("recording_id") REFERENCES "public"."recording"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog_identifier" ADD CONSTRAINT "catalog_identifier_song_id_song_id_fk" FOREIGN KEY ("song_id") REFERENCES "public"."song"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "recording_song_idx" ON "recording" USING btree ("song_id");--> statement-breakpoint
CREATE INDEX "identifier_artist_idx" ON "catalog_identifier" USING btree ("artist_id") WHERE artist_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX "identifier_album_idx" ON "catalog_identifier" USING btree ("album_id") WHERE album_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX "identifier_edition_idx" ON "catalog_identifier" USING btree ("edition_id") WHERE edition_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX "identifier_recording_idx" ON "catalog_identifier" USING btree ("recording_id") WHERE recording_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX "identifier_song_idx" ON "catalog_identifier" USING btree ("song_id") WHERE song_id IS NOT NULL;--> statement-breakpoint
ALTER TABLE "user_track_rating" ADD CONSTRAINT "user_track_rating_recording_id_recording_id_fk" FOREIGN KEY ("recording_id") REFERENCES "public"."recording"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "release_track" ADD CONSTRAINT "release_track_recording_id_recording_id_fk" FOREIGN KEY ("recording_id") REFERENCES "public"."recording"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "rating_user_recording_id_unique" ON "user_track_rating" USING btree ("user_id","recording_id");
--> statement-breakpoint
-- Bridge the bulk importer, hybrid hydration and old workers during a rolling
-- deployment. This is the only translation required for legacy MB writes.
CREATE FUNCTION catalog_register_mb() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.musicbrainz_id IS NOT NULL THEN
    INSERT INTO catalog_identifier(provider,kind,external_id,artist_id,album_id,edition_id)
    VALUES ('musicbrainz',TG_ARGV[0],NEW.musicbrainz_id::text,
        CASE WHEN TG_ARGV[0]='artist' THEN NEW.id END,
        CASE WHEN TG_ARGV[0]='album' THEN NEW.id END,
        CASE WHEN TG_ARGV[0]='edition' THEN NEW.id END)
    ON CONFLICT DO NOTHING;
    IF NOT EXISTS (SELECT FROM catalog_identifier WHERE provider='musicbrainz'
        AND kind=TG_ARGV[0] AND external_id=NEW.musicbrainz_id::text
        AND coalesce(artist_id,album_id,edition_id)=NEW.id)
    THEN RAISE EXCEPTION 'Conflicting catalog identifier'; END IF;
 END IF;
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER artist_source AFTER INSERT OR UPDATE OF musicbrainz_id ON artist
 FOR EACH ROW EXECUTE FUNCTION catalog_register_mb('artist');
--> statement-breakpoint
CREATE TRIGGER album_source AFTER INSERT OR UPDATE OF musicbrainz_id ON release_group
 FOR EACH ROW EXECUTE FUNCTION catalog_register_mb('album');
--> statement-breakpoint
CREATE TRIGGER edition_source AFTER INSERT OR UPDATE OF musicbrainz_id ON "release"
 FOR EACH ROW EXECUTE FUNCTION catalog_register_mb('edition');
--> statement-breakpoint
CREATE FUNCTION catalog_track_identity() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
 source_kind text := 'recording';
 source_id text := NEW.recording_mbid::text;
 target uuid;
BEGIN
 IF source_id IS NULL AND NEW.recording_id IS NULL THEN
   source_kind := 'track';
   source_id := NEW.musicbrainz_id::text;
 END IF;
 IF source_id IS NULL THEN
   IF NEW.recording_id IS NULL THEN
     INSERT INTO recording(title,length_ms) VALUES(NEW.title,NEW.length_ms) RETURNING id INTO NEW.recording_id;
   END IF;
   RETURN NEW;
 END IF;
 SELECT recording_id INTO target FROM catalog_identifier WHERE provider='musicbrainz'
    AND kind=source_kind AND external_id=source_id;
 IF target IS NULL THEN
    -- A concurrent first appearance may win the unique key. Roll back only
    -- the speculative recording and resolve the winner in that case.
    BEGIN
      target := NEW.recording_id;
      IF target IS NULL THEN
        INSERT INTO recording(title,length_ms) VALUES (NEW.title,NEW.length_ms) RETURNING id INTO target;
      END IF;
      INSERT INTO catalog_identifier(provider,kind,external_id,recording_id)
        VALUES ('musicbrainz',source_kind,source_id,target);
    EXCEPTION WHEN unique_violation THEN
      SELECT recording_id INTO STRICT target FROM catalog_identifier WHERE provider='musicbrainz'
        AND kind=source_kind AND external_id=source_id;
    END;
 END IF;
 IF NEW.recording_id IS NOT NULL AND NEW.recording_id <> target THEN
   RAISE EXCEPTION 'Inconsistent recording reference';
 END IF;
 NEW.recording_id := target;
 UPDATE recording SET title=NEW.title,length_ms=NEW.length_ms WHERE id=target AND title IS NULL;
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER track_identity BEFORE INSERT OR UPDATE OF recording_id,recording_mbid ON release_track
 FOR EACH ROW EXECUTE FUNCTION catalog_track_identity();
--> statement-breakpoint
CREATE FUNCTION catalog_rating_identity() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target uuid;
BEGIN
 IF NEW.recording_mbid IS NOT NULL THEN
   SELECT recording_id INTO STRICT target FROM catalog_identifier WHERE provider='musicbrainz'
    AND kind='recording' AND external_id=NEW.recording_mbid::text;
   IF NEW.recording_id IS NOT NULL AND NEW.recording_id <> target THEN
     RAISE EXCEPTION 'Inconsistent rating reference';
   END IF;
   NEW.recording_id := target;
 ELSE
   SELECT external_id::uuid INTO NEW.recording_mbid FROM catalog_identifier
     WHERE recording_id=NEW.recording_id AND provider='musicbrainz' AND kind='recording'
     ORDER BY external_id LIMIT 1;
 END IF;
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER rating_identity BEFORE INSERT OR UPDATE OF recording_id,recording_mbid ON user_track_rating
 FOR EACH ROW EXECUTE FUNCTION catalog_rating_identity();
--> statement-breakpoint
ALTER TABLE "user_profile" ADD COLUMN "pinned_album_ids" uuid[] DEFAULT '{}' NOT NULL;
--> statement-breakpoint
-- Retain the original array for rolling upgrades, including any unresolved
-- historical links. The internal projection preserves the user's order.
CREATE FUNCTION catalog_pins() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 NEW.pinned_album_ids := ARRAY(
   SELECT g.id FROM unnest(NEW."pinnedReleaseGroupIds") WITH ORDINALITY p(ref, position)
   JOIN LATERAL (
     SELECT id FROM release_group WHERE id=p.ref OR musicbrainz_id=p.ref
     ORDER BY (id=p.ref) DESC LIMIT 1
   ) g ON true ORDER BY p.position
 );
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER catalog_profile_pins BEFORE INSERT OR UPDATE OF "pinnedReleaseGroupIds" ON user_profile
 FOR EACH ROW EXECUTE FUNCTION catalog_pins();
--> statement-breakpoint
UPDATE user_profile SET "pinnedReleaseGroupIds"="pinnedReleaseGroupIds"
 WHERE cardinality("pinnedReleaseGroupIds") > 0;
--> statement-breakpoint
CREATE INDEX "release_track_recording_idx" ON "release_track" USING btree ("recording_id");
--> statement-breakpoint
-- Never publish a partial profile or a track mapped to a different source.
DO $$
BEGIN
 IF EXISTS (SELECT FROM user_profile
   WHERE cardinality(pinned_album_ids) <> cardinality("pinnedReleaseGroupIds"))
 THEN RAISE EXCEPTION 'Catalog migration could not resolve every pin'; END IF;
 IF EXISTS (
   SELECT FROM release_track t LEFT JOIN catalog_identifier c
     ON c.provider='musicbrainz' AND c.kind='recording' AND c.external_id=t.recording_mbid::text
   WHERE t.recording_mbid IS NOT NULL AND t.recording_id IS DISTINCT FROM c.recording_id
 ) THEN RAISE EXCEPTION 'Catalog migration changed a track identity'; END IF;
END $$;
