-- Recording correctness (audit DATA-14, LOG-1): the read of a paper is noted in the same transaction as its rows,
-- with the recording it made, so "this paper was recorded before" counts only papers whose rows are still counted
-- (a recording voided on the Log no longer blocks reading its paper again). Additive only: a nullable column.
ALTER TABLE "ImportFile" ADD COLUMN "recordingId" INTEGER;
