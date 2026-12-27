-- What was asked of a department (#1345, ADR 0146): units of a component at a station of an order by a day, or a plain
-- sentence. How it stands is worked out when read. A new table only: nothing is dropped, the old "Request" is untouched.
CREATE TABLE "DeptAsk" (
    "id" SERIAL NOT NULL,
    "line" TEXT NOT NULL,
    "mo" TEXT NOT NULL DEFAULT '',
    "month" TEXT NOT NULL DEFAULT '',
    "bom" TEXT NOT NULL DEFAULT '',
    "part" TEXT NOT NULL DEFAULT '',
    "station" TEXT NOT NULL DEFAULT '',
    "qty" INTEGER,
    "doneAt" INTEGER,
    "askedOn" DATE NOT NULL,
    "words" TEXT NOT NULL DEFAULT '',
    "due" DATE NOT NULL,
    "ended" TEXT,
    "endedAt" TIMESTAMP(3),
    "endedBy" TEXT,
    "endReason" TEXT NOT NULL DEFAULT '',
    "againOf" INTEGER,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeptAsk_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "DeptAsk_line_check" CHECK ("line" IN ('TR', 'LV', 'MB')),
    -- units name their order, component and station and what was done then; a sentence has words, and an order or a department
    CONSTRAINT "DeptAsk_kind_check" CHECK (
      ("qty" IS NOT NULL AND "qty" > 0 AND "doneAt" IS NOT NULL AND "doneAt" >= 0 AND "mo" <> '' AND "part" <> '' AND "station" <> '')
      OR ("qty" IS NULL AND "doneAt" IS NULL AND btrim("words") <> '' AND ("mo" <> '' OR "bom" <> '' OR "station" <> ''))
    ),
    CONSTRAINT "DeptAsk_ended_check" CHECK (("ended" IS NULL) = ("endedAt" IS NULL) AND ("ended" IS NULL OR "ended" IN ('done', 'cancelled', 'again')))
);

CREATE INDEX "DeptAsk_mo_idx" ON "DeptAsk"("mo");
CREATE INDEX "DeptAsk_endedAt_idx" ON "DeptAsk"("endedAt");

-- Every change in Change history (who, when, old -> new); the actor is named by the app (lib/db.ts AUDITED).
SELECT audit_table('DeptAsk', 'id');

GRANT SELECT ON TABLE public."DeptAsk" TO ai_reader;
