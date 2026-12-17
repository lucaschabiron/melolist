CREATE TABLE "activity_comment" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"activity_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "activity_comment_length" CHECK (char_length(btrim("activity_comment"."body")) between 1 and 1000)
);
--> statement-breakpoint
CREATE TABLE "activity_like" (
	"activity_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	CONSTRAINT "activity_like_activity_id_user_id_pk" PRIMARY KEY("activity_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "activity_comment" ADD CONSTRAINT "activity_comment_activity_id_user_activity_id_fk" FOREIGN KEY ("activity_id") REFERENCES "public"."user_activity"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_comment" ADD CONSTRAINT "activity_comment_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_like" ADD CONSTRAINT "activity_like_activity_id_user_activity_id_fk" FOREIGN KEY ("activity_id") REFERENCES "public"."user_activity"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_like" ADD CONSTRAINT "activity_like_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "activity_comment_thread_idx" ON "activity_comment" USING btree ("activity_id","created_at","id");--> statement-breakpoint
CREATE INDEX "activity_comment_user_idx" ON "activity_comment" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "activity_like_user_idx" ON "activity_like" USING btree ("user_id");