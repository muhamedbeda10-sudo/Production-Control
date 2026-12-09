import { getSoiLookup } from "@/lib/server/soi";
import { getRecentHandover, getRecentOdooClosings } from "@/lib/server/handover";
import { engineLogEntries } from "@/lib/server/tracking";
import { HandoverLog } from "@/components/HandoverLog";
import { LOG_HISTORY_ROWS, logRowsOf, mergeLogRows, odooLogRows } from "@/lib/domain/dailyLogView";
import { getCurrentUser, guardTab, hasPerm } from "@/lib/server/auth";
import { linePermKey } from "@/lib/domain/permissions";
import { getActiveLine } from "@/lib/server/line";
import { LineSwitch } from "@/components/LineSwitch";
import { RememberLastVisit } from "@/components/RememberLastVisit";
import { PageHead } from "@/components/ui";

export const dynamic = "force-dynamic";

// The Daily log's entries: the production Log the tracking engine counts (recorded through Read papers on the Plan
// Tracker, Beda 09-12), in the old log's layout, read only. What the ERP (Odoo) closed is listed with them, as before.
export default async function HandoverPage() {
  await guardTab("/handover");
  const [entries, user, soi, line, closings] = await Promise.all([
    engineLogEntries(LOG_HISTORY_ROWS).catch((e) => { console.error("daily log: the tracking engine failed", e); return null; }), getCurrentUser(), getSoiLookup(), getActiveLine(),
    // a failed read leaves the log without them
    getRecentOdooClosings(LOG_HISTORY_ROWS).catch(() => []),
  ]);
  // no engine inputs (or a failed run): the old ledger, as before
  const own = entries ? entries[line] : logRowsOf(await getRecentHandover(LOG_HISTORY_ROWS));
  const rows = mergeLogRows(own, odooLogRows(closings), own.length >= LOG_HISTORY_ROWS);

  return (
    <>
      <RememberLastVisit storageKey="handover:last" keepLine />
      <PageHead title="Daily log" sub="Every production record the tracker counts" />
      <HandoverLog rows={rows} line={line} editableDepts={[]} canReopenClosed={!!user && hasPerm(user, linePermKey(line, "closeout"))} soi={soi} head={<LineSwitch />} />
    </>
  );
}
