CREATE TABLE "bids" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"auction_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"participant_id" uuid NOT NULL,
	"amount" bigint NOT NULL,
	"seq" integer NOT NULL,
	"request_id" uuid NOT NULL,
	"placed_at" timestamp with time zone NOT NULL,
	CONSTRAINT "bids_order" UNIQUE("auction_id","seq"),
	CONSTRAINT "bids_request" UNIQUE("participant_id","request_id")
);
--> statement-breakpoint
CREATE TABLE "participants" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"auction_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"joined_at" timestamp with time zone NOT NULL,
	CONSTRAINT "participants_one_per_user" UNIQUE("auction_id","user_id"),
	CONSTRAINT "participants_number" UNIQUE("auction_id","number")
);
--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "current_price" bigint;--> statement-breakpoint
ALTER TABLE "bids" ADD CONSTRAINT "bids_auction_id_auctions_id_fk" FOREIGN KEY ("auction_id") REFERENCES "public"."auctions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bids" ADD CONSTRAINT "bids_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bids" ADD CONSTRAINT "bids_participant_id_participants_id_fk" FOREIGN KEY ("participant_id") REFERENCES "public"."participants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "participants" ADD CONSTRAINT "participants_auction_id_auctions_id_fk" FOREIGN KEY ("auction_id") REFERENCES "public"."auctions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "participants" ADD CONSTRAINT "participants_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE FUNCTION "refuse_bid_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	RAISE EXCEPTION 'Bids cannot be changed or deleted';
END;
$$;--> statement-breakpoint
CREATE TRIGGER "bids_are_permanent" BEFORE UPDATE OR DELETE ON "bids"
FOR EACH ROW EXECUTE FUNCTION "refuse_bid_change"();
