ALTER TABLE "user_follow" ADD COLUMN "id" uuid DEFAULT gen_random_uuid() NOT NULL;--> statement-breakpoint
ALTER TABLE "user_follow" ADD COLUMN "pending" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "user_follow" ADD CONSTRAINT "user_follow_id_unique" UNIQUE("id");