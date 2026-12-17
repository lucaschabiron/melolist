CREATE TABLE "diary_entry" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"release_group_id" uuid NOT NULL,
	"listened_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "favorite_artist" (
	"user_id" text NOT NULL,
	"artist_id" uuid NOT NULL,
	CONSTRAINT "favorite_artist_user_id_artist_id_pk" PRIMARY KEY("user_id","artist_id")
);
--> statement-breakpoint
CREATE TABLE "music_list" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "music_list_item" (
	"list_id" uuid NOT NULL,
	"release_group_id" uuid NOT NULL,
	"added" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "music_list_item_list_id_release_group_id_pk" PRIMARY KEY("list_id","release_group_id")
);
--> statement-breakpoint
ALTER TABLE "user_library_item" ADD COLUMN "heard" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "user_library_item" ADD COLUMN "wanted" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "user_library_item" ADD COLUMN "favorite" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "user_library_item" ADD COLUMN "archived" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "user_library_item" ADD COLUMN "copies" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "diary_entry" ADD CONSTRAINT "diary_entry_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diary_entry" ADD CONSTRAINT "diary_entry_release_group_id_release_group_id_fk" FOREIGN KEY ("release_group_id") REFERENCES "public"."release_group"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "favorite_artist" ADD CONSTRAINT "favorite_artist_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "favorite_artist" ADD CONSTRAINT "favorite_artist_artist_id_artist_id_fk" FOREIGN KEY ("artist_id") REFERENCES "public"."artist"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "music_list" ADD CONSTRAINT "music_list_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "music_list_item" ADD CONSTRAINT "music_list_item_list_id_music_list_id_fk" FOREIGN KEY ("list_id") REFERENCES "public"."music_list"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "music_list_item" ADD CONSTRAINT "music_list_item_release_group_id_release_group_id_fk" FOREIGN KEY ("release_group_id") REFERENCES "public"."release_group"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "diary_owner_date_idx" ON "diary_entry" USING btree ("user_id","listened_at","id");--> statement-breakpoint
CREATE INDEX "diary_album_date_idx" ON "diary_entry" USING btree ("user_id","release_group_id","listened_at");--> statement-breakpoint
CREATE UNIQUE INDEX "list_user_name" ON "music_list" USING btree ("user_id","name");
--> statement-breakpoint
-- Preserve explicit logs, but never invent a date from a status change.
INSERT INTO diary_entry (id,user_id,release_group_id,listened_at,created_at)
SELECT id,user_id,release_group_id,created_at,created_at FROM user_activity WHERE type='revisited';
--> statement-breakpoint
-- Old clients saved the date and the "revisited" activity a few ms apart.
INSERT INTO diary_entry (user_id,release_group_id,listened_at,created_at)
SELECT user_id,release_group_id,listened_at,updated_at FROM user_library_item l
WHERE listened_at IS NOT NULL AND NOT EXISTS (
 SELECT 1 FROM diary_entry d WHERE d.user_id=l.user_id AND d.release_group_id=l.release_group_id
 AND d.listened_at BETWEEN l.listened_at - interval '1 minute' AND l.listened_at + interval '1 minute');
--> statement-breakpoint
UPDATE user_library_item l SET
 favorite=status='loved', archived=status='shelved',
 copies=CASE WHEN owned THEN '{"other":1}'::jsonb ELSE '{}'::jsonb END,
 heard=rating IS NOT NULL OR status='loved' OR listened_at IS NOT NULL
 OR (status='listened' AND (NOT owned OR EXISTS (SELECT 1 FROM user_activity a WHERE a.user_id=l.user_id AND a.release_group_id=l.release_group_id AND a.type='listened')))
 OR EXISTS(SELECT 1 FROM diary_entry d WHERE d.user_id=l.user_id AND d.release_group_id=l.release_group_id)
 OR EXISTS(SELECT 1 FROM user_review r WHERE r.user_id=l.user_id AND r.release_group_id=l.release_group_id),
 listened_at=(SELECT max(d.listened_at) FROM diary_entry d WHERE d.user_id=l.user_id AND d.release_group_id=l.release_group_id);
--> statement-breakpoint
UPDATE user_library_item SET wanted=true WHERE status IN ('listening','backlog') AND NOT heard;
