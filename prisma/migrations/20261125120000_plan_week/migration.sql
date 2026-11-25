-- The week of its month an order is planned in: the monthly plan's WEEK
-- column ("WEEK 3", "WEEK 1-3", "DEC"), read by the import on both lines and
-- filtered on the Plan Tracker. Nullable — every order already in keeps none
-- until its month's plan is imported again.

ALTER TABLE "MasterOrder" ADD COLUMN "planWeek" TEXT;
