CREATE TYPE "public"."outcome" AS ENUM('won', 'lost');--> statement-breakpoint
CREATE TABLE "results" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"item_id" uuid NOT NULL,
	"participant_id" uuid NOT NULL,
	"outcome" "outcome" NOT NULL,
	"price" bigint,
	"reason_code" text NOT NULL,
	"reason_data" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "results_one_per_participant" UNIQUE("item_id","participant_id"),
	CONSTRAINT "results_price" CHECK (("results"."outcome" = 'won') = ("results"."price" is not null))
);
--> statement-breakpoint
ALTER TABLE "results" ADD CONSTRAINT "results_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "results" ADD CONSTRAINT "results_participant_id_participants_id_fk" FOREIGN KEY ("participant_id") REFERENCES "public"."participants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "auctions_running_index" ON "auctions" USING btree ("end_at") WHERE "auctions"."status" in ('scheduled', 'open');