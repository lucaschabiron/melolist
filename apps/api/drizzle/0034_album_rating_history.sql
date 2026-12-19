CREATE TABLE "album_rating_change" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "album_rating_change_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"item_id" uuid NOT NULL,
	"previous" integer,
	"rating" integer,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "album_rating_change" ADD CONSTRAINT "album_rating_change_item_id_user_library_item_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."user_library_item"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "album_rating_change_item_idx" ON "album_rating_change" USING btree ("item_id","id");
--> statement-breakpoint
-- Capture all album writes, including bulk imports and main review edits.
-- No scores are inferred from old reviews or listening dates.
CREATE FUNCTION record_album_rating_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    prior integer;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        prior := OLD.rating;
    END IF;
    IF NEW.rating IS DISTINCT FROM prior THEN
        INSERT INTO album_rating_change(item_id, previous, rating)
        VALUES (NEW.id, prior, NEW.rating);
    END IF;
    RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER album_rating_changed
AFTER INSERT OR UPDATE OF rating ON user_library_item
FOR EACH ROW EXECUTE FUNCTION record_album_rating_change();
