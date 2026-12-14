import { redirect } from "next/navigation";
import { guardTab } from "@/lib/server/auth";
import { filterParam } from "@/lib/domain/filterAddress";

// The Management report was merged into the Dashboard (#782, Beda 14-12): an old link opens the Dashboard on the same
// day and the same order filters (line, status), on its orders table.

export const dynamic = "force-dynamic";

export default async function ManagementReportPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await guardTab("/dashboard");
  const sp = await searchParams;
  const keep = ["day", filterParam("mgmt.line"), filterParam("mgmt.status")];
  const q = new URLSearchParams();
  for (const k of keep) { const v = sp[k]; if (typeof v === "string" && v) q.set(k, v); }
  redirect(`/dashboard${q.size ? `?${q}` : ""}#orders`);
}
