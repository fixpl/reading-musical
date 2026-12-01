CREATE TABLE "performance_stories" (
    "id" TEXT PRIMARY KEY,
    "title" TEXT NOT NULL,
    "draft" JSONB NOT NULL,
    "published" JSONB,
    "published_at" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),
    "revision" INTEGER NOT NULL DEFAULT 1 CHECK ("revision" > 0),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CHECK (("published_at" IS NULL) = ("published" IS NULL)),
    CHECK ("deleted_at" IS NULL OR "published_at" IS NULL)
);
CREATE INDEX "performance_stories_deleted_at_published_at_idx" ON "performance_stories" ("deleted_at", "published_at");
