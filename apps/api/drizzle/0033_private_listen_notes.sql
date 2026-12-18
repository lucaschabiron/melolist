ALTER TABLE "diary_entry" ADD COLUMN "note" text;--> statement-breakpoint
ALTER TABLE "diary_entry" ADD CONSTRAINT "diary_note_length" CHECK (char_length("diary_entry"."note") BETWEEN 1 AND 280);