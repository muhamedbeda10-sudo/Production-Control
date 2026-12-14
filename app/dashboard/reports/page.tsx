import { guardTab } from "@/lib/server/auth";
import { isReportKind, isReportRange } from "@/lib/domain/reportCopy";
import { ReportPreview } from "@/components/report/ReportPreview";

// Reports (#784, ADR 0102): the report picked on the Dashboard, previewed from this account's copy of its file, reviewed
// (Ready / Needs review / Blocked), then exported as that same file. The address names the report, the Dashboard's day
// and shift, and the way back to the Dashboard as it was.

export const dynamic = "force-dynamic";
export const metadata = { title: "Reports — ATC" };

type Search = { kind?: string; day?: string; shift?: string; range?: string; back?: string };

/** The way back: a Dashboard address only (never another site or screen). */
const backOf = (b: string | undefined) => (b && /^\/dashboard(?:[/?#]|$)/.test(b) && !b.startsWith("//") ? b : "/dashboard");

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Search> }) {
  await guardTab("/dashboard");
  const sp = await searchParams;
  return <ReportPreview kind={isReportKind(sp.kind) ? sp.kind : "management"} day={sp.day ?? ""} shift={sp.shift ?? "full"} range={isReportRange(sp.range) ? sp.range : "month"} back={backOf(sp.back)} />;
}
