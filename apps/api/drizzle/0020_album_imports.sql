CREATE TABLE "album_import" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"source" text NOT NULL,
	"rows" jsonb NOT NULL,
	"count" integer NOT NULL,
	"imported" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "import_token" (
	"user_id" text PRIMARY KEY NOT NULL,
	"digest" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "import_token_digest_unique" UNIQUE("digest")
);
--> statement-breakpoint
ALTER TABLE "album_import" ADD CONSTRAINT "album_import_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_token" ADD CONSTRAINT "import_token_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "album_import_owner_idx" ON "album_import" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "album_import_expiry_idx" ON "album_import" USING btree ("expires_at");