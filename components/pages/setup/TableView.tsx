"use client";

import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Button, DataTable, Empty, Facts, Section, Segmented, SidePanel, useToast, type Column } from "hadi-ui";
import { DataPage } from "hadi-ui/templates";
import { downloadXlsx } from "@/components/downloadXlsx";
import { useAddress, useGo } from "@/components/pages/useAddress";
import { componentName } from "@/lib/domain/componentName";
import { formatDate } from "@/lib/domain/format";
import { libTable } from "@/lib/domain/planLibrary";
import type { LibraryRowView, LibraryView } from "@/lib/server/planLibrary";
import type { RowChange } from "./RowDialog";
import { SetupViews, type SetupTab } from "./SetupViews";
import { groupsOf, markOf, YesNo } from "./drawn";
import { headOf, hintOf } from "./tableWords";
import { useSteps } from "@/components/pages/useSteps";
import { Strip } from "@/components/pages/strip/Strip";
import { useShown } from "@/components/pages/strip/useShown";
import { Choice } from "@/components/pages/strip/Choice";
import { Choices, useChoices } from "@/components/pages/strip/Choices";

const RowDialog = dynamic(() => import("./RowDialog").then((m) => m.RowDialog), { ssr: false });
const RowHistory = dynamic(() => import("@/components/pages/records/RowHistory").then((m) => m.RowHistory), { ssr: false });
const Photo = dynamic(() => import("@/components/pages/records/Photo").then((m) => m.Photo), { ssr: false });

const NONE = "–";
type Col = LibraryView["columns"][number];
const isNumber = (c: Col) => c.kind !== "text" && c.kind !== "date" && c.kind !== "bool";
/** A part number of 0 stands for no part of its own ("Parts # (0 = the whole component)"). */
const shownCell = (c: Col, v: string) => (!v ? NONE : v === "0" && /\(0 = /.test(c.header) ? "Whole" : c.kind === "date" ? formatDate(v) : c.kind === "bool" ? (v === "yes" ? "Yes" : "No") : c.header === "Component" ? componentName(v) : v);
const columnOf = (view: LibraryView, i: number, pinned: boolean, c: Col = view.columns[i]): Column<LibraryRowView> => ({
  id: c.header, mark: markOf(view, i), header: headOf(c.header), pinned, kind: isNumber(c) ? "number" : c.kind === "date" ? "date" : "text", width: isNumber(c) ? 110 : c.kind === "bool" ? 130 : pinned ? 200 : /^(Note|Qty columns)$/.test(c.header) ? 300 : 170,
  value: (r) => (r.cells[i] === "" ? null : isNumber(c) && !Number.isNaN(Number(r.cells[i])) ? Number(r.cells[i]) : shownCell(c, r.cells[i])),
  cell: (r) => (c.kind === "bool" ? <YesNo yes={r.cells[i] === "yes"} /> : pinned ? <b className="new-wrap">{shownCell(c, r.cells[i])}</b> : <span className="new-wrap" dir="auto">{shownCell(c, r.cells[i])}</span>),
});

/** A table of Setup (ADR 0043, ADR 0083, #1059): what the figures read, the temporary maps, and the printed forms. A row
 *  opens beside the list with all it holds, its changes, and for a form its codes and its files. */
export function TableView({ view, content, title, tabs, here, canEdit }: {
  view: LibraryView; /** What stands on this table's rows (a form's codes). */ content: LibraryView | null;
  title: string; tabs: readonly SetupTab[]; here: string; canEdit: boolean;
}) {
  const router = useRouter(), go = useGo(), toast = useToast(), spec = libTable(view.table)!;
  const [q, setQ] = useAddress("q"), [rowKey, setRowKey] = useAddress("row"), [face, setFace] = useAddress("show"), /* the group the arrows walked into: it opens */ [walked, setWalked] = useState(""), [change, setChange] = useState<RowChange | null>(null);
  const pickAt = spec.pickBy ? spec.columns.findIndex((c) => c.field === spec.pickBy) : -1, keyAt = view.keyHeader ? view.columns.findIndex((c) => c.header === view.keyHeader) : -1;
  const pickable = pickAt < 0 ? [] : [...(view.columns[pickAt].oneOf ?? new Set(view.rows.map((r) => r.cells[pickAt])))], [pick, setPick] = useChoices("pick", pickable);
  const nameOf = (r: LibraryRowView) => (keyAt >= 0 ? r.cells[keyAt] : [0, 1].map((i) => r.cells[i]).filter(Boolean).join(", ")) || "this row";
  const needle = q.trim().toLowerCase();
  const rows = view.rows.filter((r) => (pickAt < 0 || !pick.length || pick.includes(r.cells[pickAt])) && (!needle || r.cells.some((c, i) => c.toLowerCase().includes(needle) || shownCell(view.columns[i], c).toLowerCase().includes(needle))));
  const found = !!needle || pick.length > 0, groups = useMemo(() => groupsOf(view, found, rowKey), [view, found, rowKey]);
  // a form's list is short (Beda 16-12); elsewhere a column no row fills is left out of the list and kept in the form
  const columns = useMemo(() => view.columns.map((c, i) => [c, i] as const)
    .filter(([c, i]) => (spec.shown ? spec.shown.includes(spec.columns[i].field) : c.required || view.rows.some((r) => r.cells[i] !== "")))
    // what the group over the rows says stays in the columns' list, and the first of the others names the row
    .sort((a, b) => Number(!!groups?.said.has(a[1])) - Number(!!groups?.said.has(b[1])))
    .map(([, i], n) => ({ ...columnOf(view, i, n === 0), hidden: groups?.said.has(i) })), [view, spec, groups]);
  const files: Column<LibraryRowView>[] = spec.files ? [{ id: "files", header: "Files", width: 160, value: (r) => r.files?.map((f) => f.label).join(" and ") || null,
    cell: (r) => (r.files?.length ? <span className="new-answers">{r.files.map((f, i) => <Button key={f.label} variant="quiet" onClick={() => { setRowKey(r.key); setFace(`file-${i}`); }}>{f.label}</Button>)}</span> : NONE) }] : [];
  const open = view.rows.find((r) => r.key === rowKey), many = view.rows.length !== 1;
  const { onShown, steps } = useSteps(open?.key, (k) => { const r = view.rows.find((x) => x.key === k); setRowKey(k); if (r && groups) setWalked(groups.by.key(r)); });
  const { onShown: seen, shown } = useShown(rows, (r) => r.key), excel = (shown: LibraryRowView[]) => downloadXlsx(shown.map((r) => Object.fromEntries(view.columns.map((c, i) => [headOf(c.header), r.cells[i]]))), view.title, view.title);
  const reset = () => { setQ(""); setPick([]); if (view.model) go({ model: "", q: "", pick: "" }); };
  return (
    <>
      <DataPage title={view.title}
        strip={<Strip label={title} views={<SetupViews label={title} tabs={tabs} here={here} />}
          filters={(pickAt >= 0 || (spec.byModel && view.models.length > 0)) && <>
            {pickAt >= 0 && <Choices label={headOf(view.columns[pickAt].header)} value={pick} onChange={setPick} options={pickable.map((o) => ({ value: o, label: o, count: view.rows.filter((r) => r.cells[pickAt] === o).length }))} />}
            {spec.byModel && view.models.length > 0 && <Choice label="BoM" all="Every BoM" value={view.model ?? ""} onChange={(v) => go({ model: v })} options={view.models.map((m) => ({ value: m, label: m }))} />}
          </>}
          find={{ label: `Search in ${view.title}`, placeholder: `Search ${view.title.toLowerCase()}`, value: q, onChange: setQ }} on={(needle ? 1 : 0) + (pick.length ? 1 : 0) + (view.model ? 1 : 0)} onClear={reset}
          actions={canEdit && <Button variant="main" icon={<Plus size={16} aria-hidden />} onClick={() => setChange({ kind: "add" })}>Add a row</Button>}
          excel={{ run: () => excel(shown()), off: !rows.length }} />}
        table={<div className="new-list"><DataTable fill full phone="cards" key={`${view.table}-${found}-${walked}`} groupBy={groups?.by} name={`setup-${view.table.toLowerCase()}`} label={view.title} noun={{ one: "row", other: "rows" }} columns={[...columns.slice(0, 1), ...files, ...columns.slice(1)]} rows={rows} rowKey={(r) => r.key}
          onOpen={(r) => { setRowKey(r.key); setFace(""); }} openKey={open?.key ?? null} onShown={(k) => { onShown(k); seen(k); }}
          empty={<Empty title={view.rows.length ? "No row matches" : "No rows yet"} action={view.rows.length ? <Button onClick={reset}>Clear the filters</Button> : undefined}>{view.rows.length ? "Another word or choice has some." : canEdit ? "Add the first one here." : "Its rows show here."}</Empty>} /></div>}
        panel={open && <SidePanel panelKey={open.key} steps={steps} title={nameOf(open)} sub={many ? view.title : undefined} onClose={() => setRowKey("")}
          actions={canEdit && <><Button icon={<Pencil size={16} aria-hidden />} onClick={() => setChange({ kind: "edit", row: open })}>Edit</Button><Button variant="quiet" icon={<Trash2 size={16} aria-hidden />} onClick={() => setChange({ kind: "delete", row: open })}>Delete</Button></>}>
          <RowOpen key={open.key} view={view} row={open} content={content} name={nameOf(open)} asked={face} onFace={setFace} />
        </SidePanel>} />
      {change && <RowDialog view={view} change={change} name={change.kind === "add" ? "" : nameOf(change.row)} onClose={() => setChange(null)} onSaved={(what) => { setChange(null); toast(what); if (change.kind === "delete") setRowKey(""); router.refresh(); }} />}
    </>
  );
}

/** A row beside the list: every cell of it, a form's codes and its files, and what was changed on it. */
function RowOpen({ view, row, content, name, asked, onFace }: { view: LibraryView; row: LibraryRowView; content: LibraryView | null; name: string; asked: string; onFace: (face: string) => void }) {
  const spec = libTable(view.table)!, files = row.files ?? [];
  const faces = [...(content ? [{ value: "codes", label: "Codes" }] : []), { value: "details", label: "Details" }, ...files.map((f, i) => ({ value: `file-${i}`, label: f.label })), { value: "history", label: "History" }];
  const face = faces.some((f) => f.value === asked) ? asked : faces[0].value, file = face.startsWith("file-") ? files[Number(face.slice(5))] : undefined;
  return (
    <div className="new-change">
      <Segmented label="What is shown of it" value={face} onChange={onFace} options={faces} />
      {file ? <Photo key={file.url} recording={0} set={{ files: [{ name: file.name, url: file.url, size: file.size }] }} keepTurn={false} />
        : face === "history" ? <RowHistory query={`table=${spec.model}&id=${encodeURIComponent(row.key)}`} label={name} />
        : face === "codes" && content && spec.content ? <Codes view={content} by={spec.content.by} owner={row.cells[0]} />
        : <Facts items={view.columns.map((c, i) => ({ label: headOf(c.header), value: <span dir="auto" title={hintOf(c)}>{shownCell(c, row.cells[i])}</span> }))} />}
    </div>
  );
}

/** What each code printed on a form counts as. */
function Codes({ view, by, owner }: { view: LibraryView; by: string; owner: string }) {
  const spec = libTable(view.table)!, byAt = spec.columns.findIndex((c) => c.field === by), rows = view.rows.filter((r) => r.cells[byAt] === owner);
  // a paper of one line says it in its name: the same line on every code is left out
  const same = (i: number) => rows.every((r) => r.cells[i] === rows[0]?.cells[i]);
  const columns = view.columns.map((c, i) => [c, i] as const).filter(([, i]) => i !== byAt && !(spec.columns[i].field === "line" && same(i)) && rows.some((r) => r.cells[i] !== "")).map(([c, i], n) => ({ ...columnOf(view, i, n === 0), width: n === 0 ? 150 : isNumber(c) ? 80 : 130 }));
  return (
    <Section title="Codes on the form" note="Each code printed on it, and what it counts as.">
      <DataTable name="setup-form-codes" label={`Codes of ${owner}`} noun={{ one: "code", other: "codes" }} columns={columns} rows={rows} rowKey={(r) => r.key} empty={<Empty title="No codes on this form yet">They show here once the form&apos;s map is written.</Empty>} />
    </Section>
  );
}
