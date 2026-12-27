CREATE TABLE "audience_step" (
	"visit" uuid NOT NULL,
	"position" smallint NOT NULL,
	"received" timestamp with time zone DEFAULT now() NOT NULL,
	"step" text NOT NULL,
	"item" uuid,
	"tag" text NOT NULL,
	CONSTRAINT "audience_step_visit_position_pk" PRIMARY KEY("visit","position")
);
--> statement-breakpoint
CREATE INDEX "audience_step_received_idx" ON "audience_step" USING btree ("received");