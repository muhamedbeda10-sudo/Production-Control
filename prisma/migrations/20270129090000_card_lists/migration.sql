-- What the card over each kind of thing holds (#1370, Beda 27-12): one row a kind with its pieces in their order
-- ([{ "id", "most"? }], lib/domain/cardPieces.ts). No row = the card as it came. A new table only: nothing is dropped.
CREATE TABLE "CardList" (
    "id" SERIAL NOT NULL,
    "kind" TEXT NOT NULL,
    "pieces" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedBy" TEXT,

    CONSTRAINT "CardList_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CardList_check" CHECK (btrim("kind") <> '' AND jsonb_typeof("pieces") = 'array')
);

CREATE UNIQUE INDEX "CardList_kind_key" ON "CardList"("kind");

-- Every change in Change history (who, when, old -> new); the actor is named by the app (lib/db.ts AUDITED).
SELECT audit_table('CardList', 'kind');

GRANT SELECT ON TABLE public."CardList" TO ai_reader;
