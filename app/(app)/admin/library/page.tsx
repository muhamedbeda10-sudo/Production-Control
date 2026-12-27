import { opened } from "@/components/pages/opened";
import { redirect } from "next/navigation";
import { NewCounts } from "@/components/pages/NewCounts";
import { AssistantLimit, MapGapsView, ShiftHours, TableView } from "@/components/pages/setup/LazyViews";
import { MapsPage } from "@/components/pages/setup/MapsPage";
import type { SetupTab } from "@/components/pages/setup/SetupViews";
import { GAP_TABS, gapTabOf, gapsHref } from "@/lib/domain/gaps";
import { PRODUCT_LINES, lineParam } from "@/lib/domain/lines";
import { LIB_TABLES, groupOf, libTable } from "@/lib/domain/planLibrary";
import { userCan } from "@/lib/server/access";
import { connected } from "@/lib/server/assistant/provider";
import { keptOfUser } from "@/lib/server/assistant/kept";
import { assistantState } from "@/lib/server/assistant/talks";
import { getCurrentUser, guardTab } from "@/lib/server/auth";
import { partsGaps } from "@/lib/server/bomPartsCheck";
import { getShiftHours } from "@/lib/server/data";
import { pageDay } from "@/lib/server/pageDay";
import { countedMap } from "@/lib/server/partsMap";
import { libraryView } from "@/lib/server/planLibrary";
import { timed } from "@/lib/server/timing";

export const metadata = { title: "Setup — ATC" };
export const dynamic = "force-dynamic";

const at = (table: string) => `/admin/library?table=${table}`;

/** Setup, built anew (#1289, ADR 0134): the parts maps and their gaps, the factory settings the figures read, and the
 *  printed forms. The parts maps have a right of their own, by line: who holds only that sees the maps alone. */
export default function NewSetupPage(props: { searchParams: Promise<Record<string, string | undefined>> }) { return opened(page(props)); }

async function page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await getCurrentUser();
  if (!me) redirect("/login");
  const canRead = userCan(me, "planLibrary.read"), mapLines = PRODUCT_LINES.filter((l) => userCan(me, "partsMap.edit", l));
  if (!canRead && !mapLines.length) await guardTab("/admin/library"); // refused: the usual "not open to you"
  const sp = await searchParams, canHours = canRead && userCan(me, "settings.shiftHours"), canEdit = userCan(me, "planLibrary.edit"), canLimit = connected() && canRead && userCan(me, "assistant.limit");
  const asked = sp.table === "hours" && canHours ? "hours" : sp.table === "assistant" && canLimit ? "assistant" : libTable(sp.table ?? "")?.id, table = mapLines.length && (!canRead || !asked) ? "maps" : asked ?? "gaps";
  const counts = <NewCounts d={await pageDay(sp)} />;

  if (table === "maps" || table === "gaps") {
    const tabs: SetupTab[] = [...(mapLines.length ? [{ value: "maps", label: "Parts maps", href: at("maps") }] : []), ...(canRead ? GAP_TABS.map((g) => ({ value: `gaps:${g.id}`, label: g.id === "maps" ? "Map gaps" : g.label, href: gapsHref(g.id) })) : [])];
    const line = lineParam(sp.line ?? "");
    if (table === "maps") {
      const mine = line && mapLines.includes(line) ? line : mapLines[0];
      return <>{counts}<MapsPage key={mine} line={mine} lines={mapLines} model={sp.bom || (await countedMap(mine, sp))} tabs={tabs} here="maps" /></>;
    }
    const gap = gapTabOf(sp.gap);
    if (gap === "maps") return <>{counts}<MapGapsView key={line ?? "TR"} line={line ?? "TR"} found={await timed("new.setup.gaps", () => partsGaps(line ?? "TR"))} tabs={tabs} here="gaps:maps" /></>;
    return <>{counts}<TableView key={gap} view={await libraryView("gaps", sp.model ?? null, gap)} content={null} title="Parts maps" tabs={tabs} here={`gaps:${gap}`} canEdit={canEdit} /></>;
  }
  const group = table === "hours" || table === "assistant" ? "settings" : groupOf(libTable(table)!), title = group === "forms" ? "Forms" : "Factory settings";
  const tabs: SetupTab[] = [...LIB_TABLES.filter((s) => groupOf(s) === group).map((s) => ({ value: s.id as string, label: s.title, href: at(s.id) })), ...(canHours && group === "settings" ? [{ value: "hours", label: "Shift hours", href: at("hours") }] : []), ...(canLimit && group === "settings" ? [{ value: "assistant", label: "Assistant", href: at("assistant") }] : [])];
  if (table === "hours") return <>{counts}<ShiftHours hours={await getShiftHours()} tabs={tabs} here="hours" /></>;
  if (table === "assistant") {
    const [month, kept] = await Promise.all([assistantState(), keptOfUser(me.id)]);
    return <>{counts}<AssistantLimit key={month.most} month={month} kept={kept} tabs={tabs} here="assistant" /></>;
  }
  const inside = libTable(table)!.content;
  const [view, content] = await Promise.all([libraryView(table, null), inside ? libraryView(inside.table, null) : null]);
  return <>{counts}<TableView key={table} view={view} content={content} title={title} tabs={tabs} here={table} canEdit={canEdit} /></>;
}
