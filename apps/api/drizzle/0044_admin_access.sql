CREATE TABLE "admin_access" (
	"user_id" text PRIMARY KEY NOT NULL,
	"last_counter" integer,
	"failures" integer DEFAULT 0 NOT NULL,
	"reset_at" timestamp with time zone,
	"token_hash" text,
	"expires_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "admin_access" ADD CONSTRAINT "admin_access_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;