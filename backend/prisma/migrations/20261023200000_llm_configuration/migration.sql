CREATE TABLE "llm_configuration" (
  "id" TEXT NOT NULL,
  "base_url" TEXT NOT NULL,
  "model" TEXT NOT NULL,
  "encrypted_api_key" TEXT NOT NULL,
  "revision" TEXT NOT NULL,
  "updated_by_id" TEXT NOT NULL,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "llm_configuration_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "llm_configuration_singleton" CHECK ("id" = 'active')
);
