ALTER TABLE "changelog" ALTER COLUMN "title" SET DEFAULT '';--> statement-breakpoint
ALTER TABLE "changelog" ADD COLUMN "content_en" text;--> statement-breakpoint
ALTER TABLE "changelog" ADD COLUMN "published_content_en" text;