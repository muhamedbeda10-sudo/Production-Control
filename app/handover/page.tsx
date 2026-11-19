import { getSoiLookup } from "@/lib/server/soi";
import { getRecentHandover } from "@/lib/server/handover";
import { HandoverLog } from "@/components/HandoverLog";
import { LOG_HISTORY_ROWS, logRowsOf } from "@/lib/domain/dailyLogView";
import { getCurrentUser, canEditDept, guardTab } from "@/lib/server/auth";
import { DEPTS, DELIVERED_STAGE } from "@/lib/domain/constants";
import { getActiveLine } from "@/lib/server/line";
import { LV_STEPS } from "@/lib/domain/lv";
import { LineSwitch } from "@/components/LineSwitch";
import { RememberLastVisit } from "@/components/RememberLastVisit";
import { PageHead } from "@/components/ui";
import { LooseOutputBanner } from "@/components/LooseOutputBanner";
import { getLooseOutput } from "@/lib/server/looseOutput";

export const dynamic = "force-dynamic";

export default async function HandoverPage() {
  await guardTab("/handover");
  const linePromise = getActiveLine();
  // transformer rows that carry no MO count on no order: they are put on
  // their BOM's MOs here, by whoever may edit a stage's rows
  const [recent, user, soi, line, loose] = await Promise.all([
    getRecentHandover(LOG_HISTORY_ROWS), getCurrentUser(), getSoiLookup(), linePromise,
    linePromise.then((l) => (l === "LV" ? [] : getLooseOutput())),
  ]);
  // the log is the record of what the floor recorded on its worklists: an
  // admin corrects a row here, nobody adds one (the same rule the actions check)
  const editableDepts = !user?.isAdmin ? [] : line === "LV" ? [...LV_STEPS] : [...DEPTS, DELIVERED_STAGE];

  const rows = logRowsOf(recent);
  const canSpread = !!user && DEPTS.some((d) => canEditDept(user, d));

  return (
    <>
      <RememberLastVisit storageKey="handover:last" keepLine />
      <PageHead title="Daily log" sub="Every entry the tracker adds up" />
      <LooseOutputBanner boms={loose} canSpread={canSpread} where="log" />
      <HandoverLog rows={rows} line={line} editableDepts={editableDepts} soi={soi} head={<LineSwitch />} />
    </>
  );
}
