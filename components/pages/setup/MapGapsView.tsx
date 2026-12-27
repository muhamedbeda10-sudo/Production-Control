"use client";

import { useRouter } from "next/navigation";
import { Button, CountFilter, DataTable, Empty, Link, Status, type Column } from "hadi-ui";
import { DataPage } from "hadi-ui/templates";
import { downloadXlsx } from "@/components/downloadXlsx";
import { useAddress } from "@/components/pages/useAddress";
import { formatFigure } from "@/lib/domain/format";
import { gapsHref } from "@/lib/domain/gaps";
import { type ProductLine } from "@/lib/domain/lines";
import type { PartsGap } from "@/lib/tracking/bomPartsCheck";
import { SetupViews, type SetupTab } from "./SetupViews";
import { LineFilter, Strip } from "@/components/pages/strip/Strip";
import { useShown } from "@/components/pages/strip/useShown";

const words = (g: PartsGap) => (g.critical ? "Critical" : "Look at it");

/** What the parts maps of a line's active BoMs lack, the critical first, each with the way to mend it (#714). */
export function MapGapsView({ line, found, tabs, here }: { line: ProductLine; found: { boms: number; gaps: PartsGap[] } | null; tabs: readonly SetupTab[]; here: string }) {
  const router = useRouter(), [q, setQ] = useAddress("q"), [kind, setKind] = useAddress("kind"), needle = q.trim().toLowerCase();
  const all = (found?.gaps ?? []).map((g, i) => ({ ...g, id: String(i) })), kinds = [...new Set(all.map((g) => g.label))];
  const rows = all.filter((g) => (!kind || g.label === kind) && (!needle || [g.map ?? "", g.what, g.fix].some((t) => t.toLowerCase().includes(needle))));
  const { onShown, shown } = useShown(rows, (g) => g.id), excel = (shown: typeof rows) => downloadXlsx(shown.map((g) => ({ "BoM or map": g.map ?? "", "How bad": words(g), Kind: g.label, "What is wrong": g.what, "How to mend it": g.fix })), `Map gaps ${line}`, "Gaps");
  const columns: Column<PartsGap & { id: string }>[] = [
    { id: "map", header: "BoM or map", width: 190, pinned: true, value: (g) => g.map ?? null, cell: (g) => <b>{g.map ?? "–"}</b> },
    { id: "severity", header: "How bad", width: 120, value: words, cell: (g) => <Status tone={g.critical ? "danger" : "warning"}>{words(g)}</Status> },
    { id: "kind", header: "Kind", width: 190, value: (g) => g.label },
    { id: "what", header: "What is wrong", width: 420, value: (g) => g.what, cell: (g) => <span className="new-wrap">{g.what}</span> },
    { id: "fix", header: "How to mend it", width: 360, value: (g) => g.fix, cell: (g) => <span className="new-wrap"><Link href={g.href}>{g.fix}</Link></span> },
  ];
  return (
    <DataPage title="Gaps in the parts maps"
      strip={<>
        <Strip label="Parts maps" views={<SetupViews label="Parts maps" tabs={tabs} here={here} />} line={<LineFilter value={line} all={false} onPick={(l) => router.push(gapsHref("maps", l as ProductLine))} />}
          find={{ label: "Search in the gaps", placeholder: "BoM, part or word", value: q, onChange: setQ }} on={(needle ? 1 : 0) + (kind ? 1 : 0)} onClear={() => { setQ(""); setKind(""); }}
          excel={{ run: () => excel(shown()), off: !rows.length }} />
      </>}
      table={<div className="new-list"><DataTable onShown={onShown} toolbar={kinds.length > 1 && <CountFilter label="Kind of gap" value={kind ? [kind] : []} onChange={(v) => setKind(v.find((x) => x !== kind) ?? "")} options={kinds.map((k) => ({ value: k, label: k, count: all.filter((g) => g.label === k).length }))} />}
        fill full rowTone={(g) => (g.critical ? "danger" : "warning")} name="setup-map-gaps" label="Gaps in the parts maps" noun={{ one: "gap", other: "gaps" }} columns={columns} rows={rows} rowKey={(g) => g.id}
        note={found ? `${formatFigure(found.boms)} active ${found.boms === 1 ? "BoM" : "BoMs"} checked now: those with an open order on the plans or the week's sheet.` : undefined}
        empty={<Empty title={!found ? "No papers yet to check by" : all.length ? "No gap matches" : "No gaps"} action={all.length ? <Button onClick={() => { setQ(""); setKind(""); }}>Clear the filters</Button> : undefined}>{!found ? "The maps are checked once the plans are in." : all.length ? "Another word or kind has some." : "Every active BoM has a full map."}</Empty>} /></div>} />
  );
}
