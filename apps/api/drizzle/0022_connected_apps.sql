CREATE TABLE "import_client" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text,
	"callbacks" text[] NOT NULL,
	"method" text NOT NULL,
	"secret_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "import_grant" ADD COLUMN "client_name" text;--> statement-breakpoint
ALTER TABLE "import_grant" ADD COLUMN "connected_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "import_grant_client_idx" ON "import_grant" USING btree ("client");
--> statement-breakpoint
UPDATE "import_grant" SET "client_name" = CASE
    WHEN "client" = 'https://chatgpt.com/oauth/codex/client.json' THEN 'Codex'
    ELSE 'ChatGPT'
END WHERE "client_name" IS NULL;
