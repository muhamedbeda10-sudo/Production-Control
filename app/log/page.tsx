import { getCurrentUser, guardTab } from "@/lib/server/auth";
import { userCan } from "@/lib/server/access";
import { logView } from "@/lib/server/tracking";
import { PageHead } from "@/components/ui";
import { RecordingLog } from "@/components/RecordingLog";
import { timed } from "@/lib/server/timing";

export const metadata = { title: "Log — ATC" };
export const dynamic = "force-dynamic";

// The Log (H4): a day's recordings — production and attendance, the papers they came from, who and when — with the
// Day summary, and fix / void for whoever records papers. It replaces the old Daily log's Entries screen (D210), on the
// engine's own inputs (TrackRow).
export default async function LogPage({ searchParams }: { searchParams: Promise<{ day?: string; kind?: string }> }) {
  await guardTab("/log");
  const user = await getCurrentUser();
  const sp = await searchParams;
  const view = await timed("log", () => logView(/^\d{4}-\d{2}-\d{2}$/.test(sp.day ?? "") ? sp.day! : null));
  return (
    <div className="space-y-3">
      <PageHead title="Log" sub="Everything recorded, day by day: the papers, the production and the attendance" />
      {view ? (
        <RecordingLog day={view.day} days={view.days} entries={view.entries} att={view.att} zero={view.zero} files={view.files} live={view.live} initialKind={sp.kind === "att" ? "att" : "prod"} canFix={!!user && userCan(user, "papers.fix")} />
      ) : (
        <p className="text-muted">Nothing is recorded yet.</p>
      )}
    </div>
  );
}
