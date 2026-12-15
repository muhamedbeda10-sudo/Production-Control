import { redirect } from "next/navigation";
import { getReport } from "@/lib/server/reports/store";

// The production report's preview (ADR 0102) left with #802: an old link opens the Production report on Reports with
// its day and shift (Reports' first tab if it was removed).
export default async function OldReportPreview({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams, q = new URLSearchParams();
  for (const k of ["day", "shift"]) if (typeof sp[k] === "string" && sp[k]) q.set(k, sp[k] as string);
  redirect(`/reports${(await getReport("production")) ? "/production" : ""}${q.size ? `?${q}` : ""}`);
}
