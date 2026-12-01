BEGIN;

CREATE UNIQUE INDEX "productions_active_organization_id_title_key"
  ON "productions" ("organization_id", "title")
  WHERE "deleted_at" IS NULL;

DROP INDEX "productions_organization_id_title_key";

COMMIT;
