-- Report copies (#784, ADR 0102): a report's Excel file made for one account, previewed and exported as the same bytes.
-- Private: kept from ai_reader (the files and the review notes are the person's own).

-- CreateTable
CREATE TABLE "ReportCopy" (
    "id" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "scope" JSONB NOT NULL,
    "dataAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "fileName" TEXT NOT NULL,
    "bytes" BYTEA,
    "sheets" JSONB NOT NULL,
    "readiness" JSONB NOT NULL,
    "note" TEXT,
    "exportedAt" TIMESTAMP(3),

    CONSTRAINT "ReportCopy_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ReportCopy_userId_kind_createdAt_idx" ON "ReportCopy"("userId", "kind", "createdAt");

-- CreateIndex
CREATE INDEX "ReportCopy_expiresAt_idx" ON "ReportCopy"("expiresAt");

-- AddForeignKey
ALTER TABLE "ReportCopy" ADD CONSTRAINT "ReportCopy_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


REVOKE ALL ON TABLE "ReportCopy" FROM ai_reader;
