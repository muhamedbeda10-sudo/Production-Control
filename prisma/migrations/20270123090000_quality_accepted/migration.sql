-- A Data quality finding accepted as it is (#1254, Beda 22-12): old records that will not be fixed leave the list, each
-- with its reason. `mark` names the finding by what it says (never by a row's place in the Log), `count` how many of it
-- were accepted: more than that and it shows again. A new table only: nothing is dropped.
CREATE TABLE "QualityAccepted" (
    "id" SERIAL NOT NULL,
    "mark" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "acceptedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QualityAccepted_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "QualityAccepted_check" CHECK ("count" > 0 AND btrim("reason") <> '' AND btrim("mark") <> '')
);

CREATE UNIQUE INDEX "QualityAccepted_mark_key" ON "QualityAccepted"("mark");

-- Every change in Change history (who, when, old -> new); the actor is named by the app (lib/db.ts AUDITED).
SELECT audit_table('QualityAccepted', 'id');

GRANT SELECT ON TABLE public."QualityAccepted" TO ai_reader;
