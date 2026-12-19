ALTER TABLE "music_list_item" ADD COLUMN "position" integer;--> statement-breakpoint
ALTER TABLE "music_list_item" ADD COLUMN "transition" text;--> statement-breakpoint
ALTER TABLE "music_list_item" ADD CONSTRAINT "list_transition_length" CHECK (char_length("music_list_item"."transition") BETWEEN 1 AND 180);