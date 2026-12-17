CREATE TABLE "import_grant" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"client" text NOT NULL,
	"callback" text NOT NULL,
	"resource" text NOT NULL,
	"challenge" text NOT NULL,
	"code" text NOT NULL,
	"access" text,
	"access_until" timestamp with time zone,
	"refresh" text,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "import_grant_code_unique" UNIQUE("code"),
	CONSTRAINT "import_grant_access_unique" UNIQUE("access"),
	CONSTRAINT "import_grant_refresh_unique" UNIQUE("refresh")
);
--> statement-breakpoint
CREATE TABLE "import_used_refresh" (
	"digest" text PRIMARY KEY NOT NULL,
	"grant_id" uuid NOT NULL
);
--> statement-breakpoint
DROP TABLE "import_token";--> statement-breakpoint
ALTER TABLE "import_grant" ADD CONSTRAINT "import_grant_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_used_refresh" ADD CONSTRAINT "import_used_refresh_grant_id_import_grant_id_fk" FOREIGN KEY ("grant_id") REFERENCES "public"."import_grant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "import_grant_owner_idx" ON "import_grant" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "import_grant_expiry_idx" ON "import_grant" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "import_used_grant_idx" ON "import_used_refresh" USING btree ("grant_id");