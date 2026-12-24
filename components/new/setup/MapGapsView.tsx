"use client";

import { useRouter } from "next/navigation";
import { Button, CountFilter, DataTable, Empty, Link, PageBar, SearchInput, Segmented, Status, type Column } from "hadi-next";
import { DataPage } from "hadi-next/templates";
import { downloadXlsx } from "@/components/ExportButton";
import { useAddress } from "@/components/new/useAddress";
import { formatFigure } from "@/lib/domain/format";
import { gapsHref } from "@/lib/domain/gaps";
import { LINE_NAME, PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import { newHref } from "@/lib/domain/newPages";
import type { PartsGap } from "@/lib/tracking/bomPartsCheck";
import { SetupViews, type SetupTab } from "./SetupViews";

const words = (g: PartsGap) => (g.critical ? "Critical" : "Look at it");

/** What the parts maps of a line's active BoMs lack, the critical first, each with the way to mend it (#714). */
export function MapGapsView({ line, found, tabs, here }: { line: ProductLine; found: { boms: number; gaps: PartsGap[] } | null; tabs: readonly SetupTab[]; here: string }) {
  const router = useRouter(), [q, setQ] = useAddress("q"), [kind, setKind] = useAddress("kind"), needle = q.trim().toLowerCase();
  const all = (found?.gaps ?? []).map((g, i) => ({ ...g, id: String(i) })), kinds = [...new Set(all.map((g) => g.label))];
  const rows = all.filter((g) => (!kind || g.label === kind) && (!needle || [g.map ?? "", g.what, g.fix].some((t) => t.toLowerCase().includes(needle))));
  const columns: Column<PartsGap & { id: string }>[] = [
    { id: "map", header: "BoM or map", width: 190, pinned: true, value: (g) => g.map ?? null, cell: (g) => <b>{g.map ?? "–"}</b> },
    { id: "severity", header: "How bad", width: 120, value: words, cell: (g) => <Status tone={g.critical ? "danger" : "warning"}>{words(g)}</Status> },
    { id: "kind", header: "Kind", width: 190, value: (g) => g.label },
    { id: "what", header: "What is wrong", width: 420, value: (g) => g.what, cell: (g) => <span className="new-wrap">{g.what}</span> },
    { id: "fix", header: "How to mend it", width: 360, value: (g) => g.fix, cell: (g) => <span className="new-wrap"><Link href={newHref(g.href)}>{g.fix}</Link></span> },
  ];
  return (
    <DataPage title="Gaps in the parts maps"
      strip={<>
        <div className="new-bar new-wide"><PageBar label="Setup: views, line and search" views={<SetupViews label="Parts maps" tabs={tabs} here={here} />}
          filters={<div className="new-picks"><Segmented label="Line" value={line} onChange={(l) => router.push(newHref(gapsHref("maps", l as ProductLine)))} options={PRODUCT_LINES.map((l) => ({ value: l, label: LINE_NAME[l] }))} /><SearchInput label="Search in the gaps" placeholder="BoM, part or word" value={q} onChange={setQ} /></div>} on={needle ? 1 : 0} /></div>
        {kinds.length > 1 && <CountFilter label="Kind of gap" value={kind ? [kind] : []} onChange={(v) => setKind(v.find((x) => x !== kind) ?? "")} options={kinds.map((k) => ({ value: k, label: k, count: all.filter((g) => g.label === k).length }))} />}
      </>}
      table={<div className="new-list"><DataTable fill name="setup-map-gaps" label="Gaps in the parts maps" noun={{ one: "gap", other: "gaps" }} columns={columns} rows={rows} rowKey={(g) => g.id}
        onExport={(shown) => void downloadXlsx(shown.map((g) => ({ "BoM or map": g.map ?? "", "How bad": words(g), Kind: g.label, "What is wrong": g.what, "How to mend it": g.fix })), `Map gaps ${line}`, "Gaps")}
        note={found ? `${formatFigure(found.boms)} active ${found.boms === 1 ? "BoM" : "BoMs"} checked now: those with an open order on the plans or the week's sheet.` : undefined}
        empty={<Empty title={!found ? "No papers yet to check by" : all.length ? "No gap matches" : "No gaps"} action={all.length ? <Button onClick={() => { setQ(""); setKind(""); }}>Clear the filters</Button> : undefined}>{!found ? "The maps are checked once the plans are in." : all.length ? "Another word or kind has some." : "Every active BoM has a full map."}</Empty>} /></div>} />
  );
}
