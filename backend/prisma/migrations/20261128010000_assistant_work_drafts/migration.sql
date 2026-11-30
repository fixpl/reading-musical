CREATE TYPE "assistant_work_kind" AS ENUM ('REHEARSAL_REMINDER', 'INQUIRY_REPLY');

CREATE TABLE "assistant_work_drafts" (
  "id" TEXT PRIMARY KEY,
  "owner_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "kind" "assistant_work_kind" NOT NULL,
  "event_id" TEXT REFERENCES "schedule_events"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "inquiry_id" TEXT REFERENCES "inquiries"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "client_request_id" TEXT NOT NULL,
  "request_hash" TEXT NOT NULL,
  "target_label" TEXT NOT NULL,
  "recipient_count" INTEGER NOT NULL,
  "email_count" INTEGER NOT NULL,
  "preview_key" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "confirmed_at" TIMESTAMP(3),
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (("kind" = 'REHEARSAL_REMINDER' AND "event_id" IS NOT NULL AND "inquiry_id" IS NULL)
      OR ("kind" = 'INQUIRY_REPLY' AND "inquiry_id" IS NOT NULL AND "event_id" IS NULL))
);
CREATE UNIQUE INDEX "assistant_work_drafts_owner_id_client_request_id_key" ON "assistant_work_drafts"("owner_id", "client_request_id");
CREATE INDEX "assistant_work_drafts_owner_id_updated_at_idx" ON "assistant_work_drafts"("owner_id", "updated_at");
CREATE INDEX "assistant_work_drafts_event_id_idx" ON "assistant_work_drafts"("event_id");
CREATE INDEX "assistant_work_drafts_inquiry_id_idx" ON "assistant_work_drafts"("inquiry_id");
