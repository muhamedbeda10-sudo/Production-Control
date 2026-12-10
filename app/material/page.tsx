import { redirect } from "next/navigation";
import { getCurrentUser, hasPerm, guardTab } from "@/lib/server/auth";
import { MATERIAL_REMOVE_PERM } from "@/lib/domain/permissions";
import { getMaterialLog } from "@/lib/server/moMaterial";
import { PageHead } from "@/components/ui";
import { PrintHeader } from "@/components/PrintHeader";
import { ViewTabs } from "@/components/ViewTabs";
import { MaterialLogClient, type MaterialLogView } from "@/components/MaterialLogClient";
import { RememberLastVisit } from "@/components/RememberLastVisit";
import { timed } from "@/lib/server/timing";

export const metadata = { title: "Material — ATC" };
export const dynamic = "force-dynamic";

// The MATERIAL tab: every material entry — what was made of an order's part
// and the sheets and bars it took, entered on the monthly Plan Tracker's 🧱
// (and the closings recorded before).
// "Entries" lists them, "By material" adds them up code by code against the
// BOM. The old nesting sheet is no longer shown here — its lines were carried
// into the entries (an old ?view=sheet link lands on Entries). ?q= opens the
// list searched (an order's trace → Open in Material).

const VIEW_HREF: Record<MaterialLogView, string> = { entries: "/material", codes: "/material?view=codes" };

export default async function MaterialPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  await guardTab("/material");
  const me = await getCurrentUser();
  if (!me) redirect("/login");

  const sp = await searchParams;
  const view: MaterialLogView = sp.view === "codes" ? "codes" : "entries";
  // the tab's views, last in its bar
  const views = (
    <ViewTabs
      views={[
        { href: VIEW_HREF.entries, label: "Entries", title: "Every entry: the units made of an order's part and the material they took", icon: "entries" },
        { href: VIEW_HREF.codes, label: "By material", title: "The entries added up code by code, against the BOM for the same units", icon: "byMaterial" },
      ]}
      current={VIEW_HREF[view]}
      label="Material view"
    />
  );

  const { entries, truncated } = await timed("material", getMaterialLog);
  return (
    <div>
      {/* a search the address names (?q=) is that visit's, not what the tab reopens on */}
      <RememberLastVisit storageKey="material:last" forget={["q"]} />
      <PageHead title="Material" sub={view === "codes" ? "The material recorded, by code" : "Every quantity recorded, with its material"} />
      {/* both lines (UI-7): the LV panels and meter boxes have no material entries — nothing in the plans or the papers
          records what they take; they consume as their BOM says */}
      <p className="mb-2 text-xs text-muted">Transformers only — the LV panels and meter boxes have no material entries: they consume as their BOM says.</p>
      <PrintHeader title={view === "codes" ? "Material — by code" : "Material — entries"} />
      <MaterialLogClient entries={entries} truncated={truncated} view={view} views={views} canRemove={hasPerm(me, MATERIAL_REMOVE_PERM)} />
    </div>
  );
}
