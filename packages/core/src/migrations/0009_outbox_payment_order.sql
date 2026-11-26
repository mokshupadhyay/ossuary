ALTER TABLE "outbox_messages" ADD COLUMN "seq" bigint NOT NULL GENERATED ALWAYS AS IDENTITY (sequence name "outbox_messages_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1);--> statement-breakpoint
ALTER TABLE "outbox_messages" ADD COLUMN "payment_id" uuid;--> statement-breakpoint
UPDATE "outbox_messages" SET "payment_id" = ("payload"->>'paymentId')::uuid;--> statement-breakpoint
ALTER TABLE "outbox_messages" ALTER COLUMN "payment_id" SET NOT NULL;--> statement-breakpoint
CREATE INDEX "outbox_payment_seq_idx" ON "outbox_messages" USING btree ("payment_id","seq");--> statement-breakpoint
ALTER TABLE "outbox_messages" ADD CONSTRAINT "outbox_messages_seq_unique" UNIQUE("seq");
