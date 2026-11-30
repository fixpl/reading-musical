CREATE TABLE "assistant_saved_tasks" (
  "id" TEXT NOT NULL,
  "owner_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "label" VARCHAR(120) NOT NULL,
  "path" VARCHAR(300) NOT NULL,
  "production_id" TEXT REFERENCES "productions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "event_id" TEXT REFERENCES "schedule_events"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "inquiry_id" TEXT REFERENCES "inquiries"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("owner_id", "id")
);
CREATE INDEX "assistant_saved_tasks_owner_id_created_at_id_idx" ON "assistant_saved_tasks" ("owner_id", "created_at", "id");
