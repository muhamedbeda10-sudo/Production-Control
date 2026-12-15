import { redirect } from "next/navigation";
import { guardTab } from "@/lib/server/auth";
import { delayedMosHref } from "@/lib/domain/reports/links";

// The Management report was merged into the Dashboard (#782, Beda 14-12), a report since 15-12 (ADR 0107) and removed the
// same day: an old link opens the day's delayed MOs on the Production report (#819).

export const dynamic = "force-dynamic";

export default async function ManagementReportPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await guardTab("/reports");
  const day = (await searchParams).day;
  redirect(delayedMosHref(typeof day === "string" ? day : null));
}
