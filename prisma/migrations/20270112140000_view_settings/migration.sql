-- A screen's look kept as data (#875, ADR 0115, Beda 15-12 "ضيف"): a table's opening sort, column filters and saved
-- views (`table:<id>`) and the progress colour limits (`colours`), changed through the API's cards with no release
-- (lib/domain/viewSettings.ts checks them on every write and read). A new table only: nothing is dropped.

-- CreateTable
CREATE TABLE "ViewSetting" (
    "id" SERIAL NOT NULL,
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedBy" TEXT,

    CONSTRAINT "ViewSetting_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ViewSetting_key_key" ON "ViewSetting"("key");

-- What the API checks, kept by the database too.
ALTER TABLE "ViewSetting" ADD CONSTRAINT "ViewSetting_check" CHECK (("key" = 'colours' OR "key" ~ '^table:[a-z][a-z.]{1,40}$') AND jsonb_typeof("value") = 'object');

-- Every change in Change history (who, when, old -> new); the actor is named by the app (lib/db.ts AUDITED).
SELECT audit_table('ViewSetting', 'id');

-- The assistant may read them (no person's data in them).
GRANT SELECT ON TABLE public."ViewSetting" TO ai_reader;
