"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma, withAuditReason } from "@/lib/db";
import { requirePerm } from "@/lib/server/auth";
import { action } from "@/lib/server/action";
import { UserError } from "@/lib/server/errors";
import { shiftPermKey } from "@/lib/domain/permissions";
import { factoryDayISO, parseISODate } from "@/lib/domain/dates";
import { isRosterDept } from "@/lib/domain/shifts";
import { downtimeScope } from "@/lib/domain/downtime";
import { deleteShiftDaySchema, deleteShiftDaysSchema } from "@/lib/schemas/shiftHistory";

/** What a deletion took: the attendance rows, the stops and the day totals. */
export type ShiftDaysRemoved = { attendance: number; stops: number; totals: number };

/** Both entry points validate the entire request before any write. Never turn a bulk request into a range. */
async function removeDays(values: string[], raw: string[], single: boolean): Promise<ShiftDaysRemoved> {
  if (!values.length) throw new UserError("Choose at least one recorded day.");
  const datesISO = [...new Set(values.map((v) => v.trim()))];
  const dates = datesISO.map(parseISODate);
  if (dates.some((d) => !d)) throw new UserError("Pick real dates for every selected day.");
  const today = factoryDayISO(new Date());
  if (datesISO.some((d) => d > today)) throw new UserError("A selected day has not come yet.");
  const date = single ? dates[0]! : { in: dates as Date[] };
  if (!raw.length || raw.some((d) => !isRosterDept(d))) throw new UserError("Choose the departments whose day should be deleted.");
  const depts = [...new Set(raw.filter(isRosterDept))];
  // Every scope is checked before any deletion; partial permission never deletes a partial day silently.
  for (const dept of depts) {
    const guard = await requirePerm(shiftPermKey(dept));
    if (guard.error) throw new UserError(guard.error, "forbidden");
  }
  try {
    const removed = await withAuditReason(`Recorded day${datesISO.length > 1 ? "s" : ""} deleted on Shifts`, () => prisma.$transaction(async (tx) => {
      const attendance = await tx.shiftEntry.deleteMany({ where: { date, dept: { in: depts } } });
      const stops = await tx.machineDowntime.deleteMany({ where: { date, ...downtimeScope(depts) } });
      const totals = await tx.deptDayHours.deleteMany({ where: { date, dept: { in: depts } } });
      return { attendance: attendance.count, stops: stops.count, totals: totals.count };
    }, { isolationLevel: "Serializable" }));
    for (const path of ["/shifts", "/", "/dashboard", "/tracker"]) revalidatePath(path);
    return removed;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") throw new UserError("The selected records changed at the same time. Reload and try again.", "stale");
    throw error;
  }
}

/** Delete only the selected departments' shift-log data, atomically. Production output and worker profiles are separate records. */
export const deleteRecordedShiftDay = action(deleteShiftDaySchema, "signedIn", async ({ date, depts }) => removeDays([date], depts, true), "delete the day");

/** Exact-date bulk deletion: one permission-checked transaction, no partial success. */
export const deleteRecordedShiftDays = action(deleteShiftDaysSchema, "signedIn", async ({ dates, depts }) => removeDays(dates, depts, false), "delete the days");
