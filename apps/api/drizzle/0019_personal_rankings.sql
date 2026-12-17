CREATE TABLE "ranking_board" (
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"share_limit" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "ranking_board_user_id_kind_pk" PRIMARY KEY("user_id","kind"),
	CONSTRAINT "ranking_scope" CHECK (kind IN ('albums','tracks') AND share_limit IN (0,10,50,100,500))
);
--> statement-breakpoint
CREATE TABLE "ranking_event" (
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"revision" integer NOT NULL,
	"action" text NOT NULL,
	"item_id" uuid NOT NULL,
	"other_id" uuid,
	"position" integer,
	CONSTRAINT "ranking_event_user_id_kind_revision_pk" PRIMARY KEY("user_id","kind","revision"),
	CONSTRAINT "ranking_action" CHECK (
    (action IN ('win','tie','skip') AND other_id IS NOT NULL AND other_id <> item_id AND position IS NULL)
    OR (action='move' AND position IS NOT NULL AND position > 0 AND other_id IS NULL)
    OR (action='release' AND other_id IS NULL AND position IS NULL))
);
--> statement-breakpoint
ALTER TABLE "ranking_board" ADD CONSTRAINT "ranking_board_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ranking_event" ADD CONSTRAINT "ranking_event_user_id_kind_ranking_board_user_id_kind_fk" FOREIGN KEY ("user_id","kind") REFERENCES "public"."ranking_board"("user_id","kind") ON DELETE cascade ON UPDATE no action;