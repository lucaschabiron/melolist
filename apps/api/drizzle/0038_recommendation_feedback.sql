CREATE TABLE "recommendation_feedback" (
	"user_id" text NOT NULL,
	"album_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"opened_at" timestamp with time zone,
	"hidden_at" timestamp with time zone,
	CONSTRAINT "recommendation_feedback_user_id_album_id_pk" PRIMARY KEY("user_id","album_id"),
	CONSTRAINT "recommendation_reason" CHECK ("recommendation_feedback"."reason" IN ('genre','artist','listeners','recent','explore')),
	CONSTRAINT "recommendation_action" CHECK ("recommendation_feedback"."opened_at" IS NOT NULL OR "recommendation_feedback"."hidden_at" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "recommendation_feedback" ADD CONSTRAINT "recommendation_feedback_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recommendation_feedback" ADD CONSTRAINT "recommendation_feedback_album_id_release_group_id_fk" FOREIGN KEY ("album_id") REFERENCES "public"."release_group"("id") ON DELETE cascade ON UPDATE no action;