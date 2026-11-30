CREATE TYPE "assistant_conversation_turn_status" AS ENUM ('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED');
CREATE TABLE "assistant_conversations" (
  "id" TEXT PRIMARY KEY,
  "owner_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "title" VARCHAR(120) NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "assistant_conversations_owner_id_updated_at_id_idx" ON "assistant_conversations"("owner_id", "updated_at", "id");
CREATE TABLE "assistant_conversation_turns" (
  "id" TEXT PRIMARY KEY,
  "conversation_id" TEXT NOT NULL REFERENCES "assistant_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "client_request_id" TEXT NOT NULL,
  "request_hash" TEXT NOT NULL,
  "question" VARCHAR(1000) NOT NULL,
  "context" JSONB NOT NULL,
  "context_key" TEXT NOT NULL,
  "context_label" TEXT NOT NULL,
  "history" JSONB NOT NULL,
  "previous_request" TEXT,
  "inquiry_ids" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "answer" JSONB,
  "status" "assistant_conversation_turn_status" NOT NULL DEFAULT 'QUEUED',
  "error" VARCHAR(300),
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "next_attempt_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lease_token" TEXT,
  "lease_until" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completed_at" TIMESTAMP(3)
);
CREATE UNIQUE INDEX "assistant_conversation_turns_conversation_id_client_request_id_key" ON "assistant_conversation_turns"("conversation_id", "client_request_id");
CREATE UNIQUE INDEX "assistant_conversation_one_pending_turn" ON "assistant_conversation_turns"("conversation_id") WHERE "status" IN ('QUEUED', 'RUNNING');
CREATE INDEX "assistant_conversation_turns_conversation_id_created_at_id_idx" ON "assistant_conversation_turns"("conversation_id", "created_at", "id");
CREATE INDEX "assistant_conversation_turns_status_next_attempt_at_idx" ON "assistant_conversation_turns"("status", "next_attempt_at");
CREATE INDEX "assistant_conversation_turns_inquiry_ids_idx" ON "assistant_conversation_turns" USING GIN ("inquiry_ids");
