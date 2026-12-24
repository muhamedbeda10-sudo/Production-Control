import { redirect } from "next/navigation";
import { getCurrentUser, guardTab } from "@/lib/server/auth";
import { userCan } from "@/lib/server/access";
import { libraryView } from "@/lib/server/planLibrary";
import { libTable, type LibTableId } from "@/lib/domain/planLibrary";
import { PRODUCT_LINES, lineParam, type ProductLine } from "@/lib/domain/lines";
import { partsGaps } from "@/lib/server/bomPartsCheck";
import { countedMap } from "@/lib/server/partsMap";
import { gapTabOf } from "@/lib/domain/gaps";
import { PlanLibrary } from "@/components/PlanLibrary";
import { getShiftHours } from "@/lib/server/data";

export const metadata = { title: "Setup — ATC" };
export const dynamic = "force-dynamic";

// Setup › Configuration (ADR 0043, #418): the tables every plan is built from, kept in this app. Whoever sees
// Planning reads them; the planLibrary.edit key (the admins) changes them. The parts maps open first, with their own
// right (partsMap.edit, which a person may hold without Planning: they see the maps alone); a BoM's map opens here from
// the Plan Tracker, the MO Parts window and the "no parts map" note (?table=maps&line=TR&bom=…). Gaps is the one tab of
// what a map lacks (#714, ?table=gaps&gap=maps|temporary): the parts check of a line's active BoMs, then the temporary
// maps kept as gap rows.
export default async function PlanLibraryPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await getCurrentUser();
  if (!me) redirect("/login");
  const canRead = userCan(me, "planLibrary.read");
  const mapLines = PRODUCT_LINES.filter((l) => userCan(me, "partsMap.edit", l));
  if (!canRead && !mapLines.length) await guardTab("/admin/library"); // refused: the usual "not your screen"
  const sp = await searchParams;
  // Factory settings › Shift hours (the shift hours and days off, ADR 0114): an admin's, beside the settings tables
  const canHours = userCan(me, "settings.shiftHours");
  const table = sp.table === "hours" && canRead && canHours ? "hours" : libTable(sp.table ?? "")?.id;
  const asked = mapLines.length && (!canRead || !table) ? "maps" : table ?? "gaps";
  const line: ProductLine = lineParam(sp.line ?? "") ?? mapLines[0] ?? "TR";
  const gap = gapTabOf(sp.gap), gapLine = lineParam(sp.line ?? "") ?? "TR";
  const checked = asked === "gaps" && gap === "maps";
  return (
    <PlanLibrary
      table={asked}
      hours={canHours && canRead ? await getShiftHours() : null}
      first={asked === "maps" || asked === "hours" || checked ? null : await libraryView(asked as LibTableId, sp.model ?? null, asked === "gaps" && gap !== "maps" ? gap : undefined)}
      content={libTable(asked)?.content ? await libraryView(libTable(asked)!.content!.table, null) : null}
      gap={gap}
      gapLine={gapLine}
      partsGaps={checked ? await partsGaps(gapLine) : null}
      canRead={canRead}
      canEdit={userCan(me, "planLibrary.edit")}
      mapLines={mapLines}
      mapLine={mapLines.includes(line) ? line : mapLines[0] ?? "TR"}
      mapModel={sp.bom || (asked === "maps" && (await countedMap(line, sp))) || null}
    />
  );
}
