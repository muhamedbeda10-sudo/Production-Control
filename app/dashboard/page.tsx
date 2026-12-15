import { redirect } from "next/navigation";
import { getReport } from "@/lib/server/reports/store";

// The Dashboard is a report since 15-12 (ADR 0107, #802): an old link or bookmark opens it with its day, shift, month and
// the orders table's filters (Reports' first tab if it was removed).
export default async function DashboardPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = new URLSearchParams(Object.entries(await searchParams).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])));
  redirect(`/reports${(await getReport("dashboard")) ? "/dashboard" : ""}${sp.size ? `?${sp}` : ""}`);
}
