import { redirect } from "next/navigation";
import { getCurrentUser, guardTab } from "@/lib/server/auth";
import { userCan } from "@/lib/server/access";
import { libraryView } from "@/lib/server/planLibrary";
import { libTable, type LibTableId } from "@/lib/domain/planLibrary";
import { PRODUCT_LINES, lineParam, type ProductLine } from "@/lib/domain/lines";
import { partsGaps } from "@/lib/server/bomPartsCheck";
import { gapTabOf } from "@/lib/domain/gaps";
import { PlanLibrary } from "@/components/PlanLibrary";

export const metadata = { title: "Planning library — ATC" };
export const dynamic = "force-dynamic";

// Admin › Planning library (ADR 0043, #418): the tables every plan is built from, kept in this app. Whoever sees
// Planning reads them; the planLibrary.edit key (the admins) changes them. The parts maps sit beside the cut parts, with
// their own right (partsMap.edit, which a person may hold without Planning: they see the maps alone); a BoM's map opens
// here from the Plan Tracker, the MO Parts window and the "no parts map" note (?table=maps&line=TR&bom=…). Gaps is the one
// tab of what a map or the library lacks (#714, ?table=gaps&gap=maps|temporary|library): the parts check of a line's
// active BoMs, then the kept gap rows split in two.
export default async function PlanLibraryPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await getCurrentUser();
  if (!me) redirect("/login");
  const canRead = userCan(me, "planLibrary.read");
  const mapLines = PRODUCT_LINES.filter((l) => userCan(me, "partsMap.edit", l));
  if (!canRead && !mapLines.length) await guardTab("/admin/library"); // refused: the usual "not your screen"
  const sp = await searchParams;
  const asked = (sp.table === "maps" || !canRead) && mapLines.length ? "maps" : libTable(sp.table ?? "")?.id ?? "models";
  const line: ProductLine = lineParam(sp.line ?? "") ?? mapLines[0] ?? "TR";
  const gap = gapTabOf(sp.gap), gapLine = lineParam(sp.line ?? "") ?? "TR";
  const checked = asked === "gaps" && gap === "maps";
  return (
    <PlanLibrary
      table={asked}
      first={asked === "maps" || checked ? null : await libraryView(asked as LibTableId, sp.model ?? null, asked === "gaps" && gap !== "maps" ? gap : undefined)}
      gap={gap}
      gapLine={gapLine}
      partsGaps={checked ? await partsGaps(gapLine).catch(() => null) : null}
      canRead={canRead}
      canEdit={userCan(me, "planLibrary.edit")}
      mapLines={mapLines}
      mapLine={mapLines.includes(line) ? line : mapLines[0] ?? "TR"}
      mapModel={sp.bom ?? null}
    />
  );
}
