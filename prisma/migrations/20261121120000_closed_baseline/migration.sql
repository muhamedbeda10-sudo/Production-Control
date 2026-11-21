-- The Plan Tracker's Closed column (was Close-out): it starts from each order's
-- Delivered as it stands now, and the Close-out rows ticked Done from now on
-- add to it. Delivered here is what the tracker shows: the ledger's Delivered
-- rows of the order and component, held to the order's qty when it has one.
-- A transformer's per component (CF, TC, TN, CB, AR, MB); a panel's under PNL.

CREATE TABLE "ClosedBaseline" (
    "mo" TEXT NOT NULL,
    "item" TEXT NOT NULL,
    "qty" DOUBLE PRECISION NOT NULL,
    CONSTRAINT "ClosedBaseline_pkey" PRIMARY KEY ("mo", "item")
);

CREATE TABLE "ClosedBaselineRun" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "takenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ClosedBaselineRun_pkey" PRIMARY KEY ("id")
);

INSERT INTO "ClosedBaseline" ("mo", "item", "qty")
SELECT h."mo", h."item",
       CASE WHEN o."planQty" > 0 THEN LEAST(SUM(h."qty"), o."planQty") ELSE SUM(h."qty") END
FROM "HandoverEntry" h
JOIN "MasterOrder" o ON o."mo" = h."mo"
WHERE h."dept" = 'Delivered'
  AND ((o."line" = 'LV' AND h."item" = 'PNL')
    OR (o."line" <> 'LV' AND h."item" IN ('CF', 'TC', 'TN', 'CB', 'AR', 'MB')))
GROUP BY h."mo", h."item", o."planQty"
HAVING SUM(h."qty") > 0;

INSERT INTO "ClosedBaselineRun" ("id", "takenAt") VALUES (1, CURRENT_TIMESTAMP);
