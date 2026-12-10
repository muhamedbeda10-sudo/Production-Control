"use client";

import { LiftedBar } from "@/components/LiftedBar";
import { orderHref } from "@/lib/domain/links";
import Link from "next/link";

import { BrickWall, Check, ChevronDown, ChevronUp, CornerDownRight, Copy, Pencil, Trash2, X } from "lucide-react";
import { CellEditor, TableEmpty, TableFrame, Th, useConfirm, useRowMenu, useSheet } from "@/components/DataTable";
import type { SheetCols } from "@/lib/domain/sheet";
import { formatDate, formatDateTime } from "@/lib/domain/format";
import { IconTag } from "@/components/Badge";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useEffectEvent, useMemo, useState, Fragment, type MouseEvent as ReactMouseEvent } from "react";
import { CLOSEOUT_PRODUCTS, CLOSEOUT_STATUSES, CLOSEOUT_OPEN_STATUS, CLOSEOUT_DONE_STATUS, CLOSEOUT_CANCELLED_STATUS, CANCEL_NEEDS_NOTE, cancelLocked, reasonNotes, isCancelledStatus, isDoneStatus, isOpenStatus, EMPTY_CLOSEOUT_FILTERS, parseStoredCloseoutFilters, filterCloseoutEntries, visibleCloseoutEntries, groupCloseoutEntries, splitRowsUnderParents, clusterBySoi, closeoutItemTotals, closeoutScopeLabel, singleDayOf, type CloseoutEntryView, type CloseoutGroup, type CloseoutTone, type CloseoutFilters } from "@/lib/domain/closeout";
import { LV_PRODUCTS } from "@/lib/domain/lv";
import { PRODUCT_LINES, isProductLine, resolveLine, type ProductLine } from "@/lib/domain/lines";
import { useActiveLine, useLineKey } from "@/components/LineContext";
import { OrderLink, Soi } from "@/components/ui";
import { Modal, ModalSection } from "@/components/Modal";
import { updateCloseoutEntry, deleteCloseoutEntry, setCloseoutStatus, setCloseoutMo, updateCloseoutGroup, deleteCloseoutEntries } from "@/app/closeout/actions";
import { factoryDayISO } from "@/lib/domain/dates";
import { TableExport } from "@/components/TableExport";
import { DateInput, Field, Select } from "@/components/primitives";
import { Msg } from "@/components/CloseoutAction";
import { useAction } from "@/components/FormAction";
import type { Result } from "@/lib/domain/result";
import { NotesCell } from "@/components/CloseoutNotes";
import { MARK_WORDS, MoMaterialEditor } from "@/components/MoMaterialPopup";
import { RowMaterialQty } from "@/components/RowMaterialQty";
import { BORN_SOURCES } from "@/lib/domain/closeoutMirror";
import { ENTRY_MATERIAL_FLAG, ENTRY_MATERIAL_STATES, combineMaterialStates, hasMaterialPart, type EntryMaterialState } from "@/lib/domain/moMaterial";
import { DEFAULT_CLOSEOUT_FILTERS, FilterFields, CloseoutItemCards, ResetFilters, filtersChanged, useStoredString } from "@/components/CloseoutFilters";

// The Close-out log — the office's daily log of the ERP close attempts, one strip per
// row, the columns of the sheet it replaces: Date · SOI# · FG-CODE · Product ·
// MO# · QTY · Status. The page adds no rows of its own: a row is BORN here when
// a closing — a transformer's delivery, an LV painting — writes it with everything but
// the ERP's MO, which the clerk types in place — and an FG-CODE the app had to
// compose is flagged until it is looked at — or comes from the assistant. The
// planner moves the Status in place and keeps Notes on it — a list: a click on
// a note rewrites it, a click on the line under it adds one, each deletable.

// ---- the row form: one strip, the sheet's columns in the sheet's order ----

const F = "px-2 py-1.5 text-sm font-semibold";

/** The Product column's vocabulary: the transformers' parts, or the panel
 *  types. Suggestions only — the field takes anything typed. */
const PRODUCTS_OF: Record<ProductLine, readonly string[]> = {
  TR: CLOSEOUT_PRODUCTS,
  LV: LV_PRODUCTS,
  MB: ["DMB", "SMB"], // the meter box models tracked (ADR 0027)
};

function RowFields({
  e,
  day,
  knownSois,
  disabled,
  shared = false,
}: {
  e?: CloseoutEntryView;
  day: string;
  knownSois: string[];
  disabled?: boolean;
  /** A merged line's fields: what its rows share — no date, no quantity. */
  shared?: boolean;
}) {
  const line = useActiveLine();
  const today = factoryDayISO(new Date());
  const born = isBorn(e);
  return (
    <>
      {!shared && (
        <Field hint="Date of the close attempt" label="Date" className="w-[8.5rem]">
          <DateInput name="date" aria-label="Date" defaultValue={e?.dateISO ?? singleDayOf(day) ?? today} required disabled={disabled} className="px-2 ltr tabnum" />
        </Field>
      )}
      <Field hint="SOI#" label="SOI#" className="w-28">
        <input type="text" name="soi" list="closeout-sois" aria-label="SOI" defaultValue={e?.soi ?? ""} disabled={disabled} placeholder="SOI#" className={`${F} ltr w-full`} />
        <datalist id="closeout-sois">{knownSois.map((s) => <option key={s} value={s} />)}</datalist>
      </Field>
      <Field hint="Product" label="Product" className="w-32">
        <input type="text" name="product" list="closeout-products" aria-label="Product" defaultValue={e?.product ?? ""} required disabled={disabled} placeholder="Product" className={`${F} w-full`} />
        <datalist id="closeout-products">{PRODUCTS_OF[line].map((p) => <option key={p} value={p} />)}</datalist>
      </Field>
      {!shared && (
        <Field hint={e?.fgGuessed ? "Composed from the part and its BOM — check it; saving the row confirms it" : "The item's code from the sheet or the closing"} label="FG-CODE" className="w-48">
          <input type="text" name="fgCode" aria-label="FG-CODE" defaultValue={e?.fgCode ?? ""} disabled={disabled} placeholder="FB-…" className={`${F} ltr w-full`} />
        </Field>
      )}
      <Field hint="ERP MO number (SF01/MO/…)" label="MO#" className="w-44">
        <input type="text" name="closeoutMo" aria-label="MO#" defaultValue={e?.closeoutMo ?? ""} required={!born} disabled={disabled} placeholder="SF01/MO/…" className={`${F} ltr w-full`} />
      </Field>
      {!shared && (
        <Field hint="Quantity" label="QTY" className="w-20">
          <input name="qty" type="number" step="1" min="0" aria-label="QTY" defaultValue={e?.qty ?? ""} required disabled={disabled} placeholder="QTY" className={`${F} ltr tabnum w-full font-extrabold`} />
        </Field>
      )}
      <Field hint="Status" label="Status" className="w-40">
        <Select name="status" aria-label="Status" defaultValue={e?.status ?? "MO to be close"} disabled={disabled} className="px-2">
          {statusOptions(e?.status).map((s) => {
            // cancelled only with a reason: a new row has none, an open one needs a note first
            const locked = isCancelledStatus(s) && cancelLocked(e?.status, reasonNotes(e?.notes ?? []).length);
            return <option key={s} value={s} disabled={locked}>{s}{locked ? " — add a note first" : ""}</option>;
          })}
        </Select>
      </Field>
    </>
  );
}

// ---- Status: the planner's ✓ / ✗, ticked in place ----

/** The Edit form's status choices, plus whatever the row already says if it is not one of them. */
function statusOptions(current?: string | null): string[] {
  const cur = (current ?? "").trim();
  return cur && !(CLOSEOUT_STATUSES as readonly string[]).includes(cur) ? [...CLOSEOUT_STATUSES, cur] : [...CLOSEOUT_STATUSES];
}

const TONE_PILL: Record<CloseoutTone, string> = { ok: "pill-ok", warn: "pill-warn", bad: "pill-bad", muted: "pill-muted" };

/** A row born from a closing in the ledger (old rows from before were typed or imported). */
function isBorn(e?: CloseoutEntryView | null): boolean {
  return !!e && BORN_SOURCES.includes(e.source);
}

/** A merged line's day — or its first and last day, when the same MO's
 *  closings were recorded on several. */
function dayRange(rows: CloseoutEntryView[]): string {
  const days = rows.map((r) => r.dateISO).sort();
  const first = days[0], last = days[days.length - 1];
  return first === last ? formatDate(first) : `${formatDate(first)} – ${formatDate(last)}`;
}

/** The row's BOM, and a quiet mark when it is less than certain. */

function BomValue({ bom, line }: { bom: CloseoutEntryView["bom"]; line: string }) {
  if (bom.boms.length === 0) return <span className="text-muted">—</span>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {/* each BOM opens its orders on the Plan Tracker — the row's own click stays the material */}
      {bom.boms.map((b, i) => (
        <Fragment key={b}>
          {i > 0 && " / "}
          <Link href={orderHref({ bom: b, line: resolveLine(line) })} onClick={(ev) => ev.stopPropagation()} className="text-brand-ink hover:underline" title="Open the code's orders on the Plan Tracker">{b}</Link>
        </Fragment>
      ))}
      {bom.boms.length > 1 && <span className="pill pill-warn text-label" title="The SOI has several BOMs — the row does not say which">{bom.boms.length} BOMs</span>}
    </span>
  );
}

/** Who recorded the row — the closings of a merged line may be several people's. */
function ByValue({ names }: { names: string[] }) {
  if (names.length === 0) return <span className="text-muted" title="The closing that wrote this row is gone — nobody is named">—</span>;
  return (
    <span title={`Recorded by ${names.join(", ")}`}>
      {names[0]}
      {names.length > 1 && <span className="text-muted tabnum"> +{names.length - 1}</span>}
    </span>
  );
}

function bomTitle(e: CloseoutEntryView): string {
  const how = e.bom.via === "soi" ? "the SOI's order" : "the row";
  return e.bom.boms.length ? `BOM from ${how}` : "No BOM known for this row";
}

/** One value typed straight into the row and saved on Enter or blur — the ERP's
 *  MO on a born row. */
function InlineValue({ ids, name, value, placeholder, action, warn, hint, list }: {
  /** The rows the value is written to — one, or every row of a merged line. */
  ids: number[]; name: "closeoutMo"; value: string; placeholder: string; warn: boolean; hint: string; list?: string;
  action: (fd: FormData) => Promise<Result<unknown>>;
}) {
  const a = useAction();
  function submit(v: string) {
    const fd = new FormData();
    fd.set("ids", ids.join(","));
    fd.set(name, v);
    a.run(action, fd, "Saved.");
  }
  return (
    <span className="inline-flex flex-col no-print">
      <CellEditor
        type="text" col={name} value={value} onCommit={submit} list={list} disabled={a.pending} warn={warn}
        placeholder={placeholder} title={hint} ariaLabel="MO#"
        className="ltr font-bold !w-40"
      />
      {a.msg?.ok === false && <span role="alert" className="text-label text-bad-fg">{a.msg.text}</span>}
    </span>
  );
}

function DoneStamp({ e }: { e: CloseoutEntryView }) {
  if (!e.done || !e.doneAtISO) return null;
  return (
    <span className="text-label text-muted tabnum ltr" title="When the status was moved to Done — the day the dashboard counts the close on" suppressHydrationWarning>
      closed {formatDateTime(e.doneAtISO)}
    </span>
  );
}

/**
 * The planner's marks: ✓ closes the row once its MO is closed on the ERP, ✗
 * cancels it — only once a note says why; a second click on the lit mark
 * opens the row again. A row carrying an older word (Pending, Blocked, the
 * sheet's own) shows it beside the marks.
 */
function StatusCell({ e, canEdit, ids }: { e: CloseoutEntryView; canEdit: boolean; ids?: number[] }) {
  const a = useAction();
  const [confirm, confirmDialog] = useConfirm();
  // ✗ pressed before a note: said under the marks — a phone has no tooltip
  const [needNote, setNeedNote] = useState(false);
  const targets = ids ?? [e.id];
  const done = isDoneStatus(e.status);
  const cancelled = isCancelledStatus(e.status);
  const other = !done && !cancelled && !isOpenStatus(e.status);
  if (!canEdit) {
    return (
      <span className="inline-flex flex-col">
        <span className={`pill ${TONE_PILL[e.tone]}`}>{e.status}</span>
        <DoneStamp e={e} />
      </span>
    );
  }
  const locked = cancelLocked(e.status, reasonNotes(e.notes).length);
  async function tick(mark: typeof CLOSEOUT_DONE_STATUS | typeof CLOSEOUT_CANCELLED_STATUS) {
    setNeedNote(false);
    if (mark === CLOSEOUT_CANCELLED_STATUS && locked) { setNeedNote(true); return; }
    // a second click on the lit mark opens the row again
    const reopen = mark === CLOSEOUT_DONE_STATUS ? done : cancelled;
    const next = reopen ? CLOSEOUT_OPEN_STATUS : mark;
    // leaving Done forgets the moment it was closed on — the dashboard counts that day
    if (done) {
      const ok = await confirm({
        title: reopen ? "Open this row again?" : "Cancel this closed row?",
        body: <>It was closed {e.doneAtISO ? formatDateTime(e.doneAtISO) : ""}.{reopen ? <> Ticking <Check size={12} className="inline -mt-0.5" role="img" aria-label="tick" /> again closes it from that moment.</> : ""}</>,
        confirmLabel: reopen ? "Open again" : "Cancel the row",
        danger: !reopen,
      });
      if (!ok) return;
    }
    const fd = new FormData();
    fd.set("ids", targets.join(","));
    fd.set("status", next);
    a.run(setCloseoutStatus, fd, "Saved.");
  }
  return (
    <span className="inline-flex flex-col gap-0.5">
      <span className={`pill ${TONE_PILL[e.tone]} print-only`}>{e.status}</span>
      <span className="inline-flex items-center gap-1 no-print" role="group" aria-label="Status">
        {other && <span className={`pill ${TONE_PILL[e.tone]}`} title="The row's earlier status — Done or Cancelled replaces it">{e.status}</span>}
        <button
          type="button"
          className="icon-btn tick tick-ok"
          aria-pressed={done}
          disabled={a.pending}
          onClick={() => tick(CLOSEOUT_DONE_STATUS)}
          // a toggle keeps one name — aria-pressed says whether it is ticked
          aria-label="Done"
          title={done ? "Done — click to open the row again" : "Mark Done once the MO is closed on the ERP — saves at once, and the row moves to the Closed dashboard"}
        >
          <Check size={15} strokeWidth={3} aria-hidden />
        </button>
        <button
          type="button"
          className="icon-btn tick tick-bad"
          aria-pressed={cancelled}
          // focusable while locked, so a press says why rather than nothing
          aria-disabled={locked || undefined}
          disabled={a.pending}
          onClick={() => tick(CLOSEOUT_CANCELLED_STATUS)}
          aria-label="Cancelled"
          title={cancelled ? "Cancelled — click to open the row again" : locked ? CANCEL_NEEDS_NOTE : "Cancel the row — the note says why"}
        >
          <X size={15} strokeWidth={3} aria-hidden />
        </button>
      </span>
      <DoneStamp e={e} />
      {needNote && locked && <span className="text-label text-bad-fg whitespace-normal max-w-[12rem]" role="alert">{CANCEL_NEEDS_NOTE}</span>}
      {a.msg?.ok === false && <span role="alert" className="text-label text-bad-fg">{a.msg.text}</span>}
      {confirmDialog}
    </span>
  );
}

/** One colour for rows read together: green every one's BOM material set, red
 *  none, yellow in between — null when none names an order with a material part. */
function materialOf(rows: readonly CloseoutEntryView[]): EntryMaterialState | null {
  return combineMaterialStates(rows.flatMap((r) => (r.material ? [r.material] : [])));
}

/** What a row (or a merged line's rows) reads the material of: each closing
 *  naming an order and a part with a material — null when none does. */
function materialRows(rows: readonly CloseoutEntryView[]) {
  const picked = rows.flatMap((r) => (r.mo && r.item && hasMaterialPart(r.item) ? [{ mo: r.mo, item: r.item, qty: r.qty }] : []));
  if (picked.length === 0) return null;
  const mos = [...new Set(picked.map((r) => r.mo))];
  return { rows: picked, mos, items: [...new Set(picked.map((r) => r.item))], label: mos.length === 1 ? mos[0] : `${mos.length} MOs` };
}

/** A click on a row opens its material for its quantity; the row's menu
 *  (right-click) changes the figures. A click on a control in the row (a
 *  link, a tick, a note, a field) stays that control's, a click in a popup
 *  over the row (React bubbles portals) is not the row's, and a drag to
 *  select text is not a click. */
function useRowMaterial(rows: readonly CloseoutEntryView[], on: boolean) {
  const target = useMemo(() => (on ? materialRows(rows) : null), [rows, on]);
  const [open, setOpen] = useState<null | "qty" | "edit">(null);
  const onClick = (e: ReactMouseEvent<HTMLTableRowElement>) => {
    if (!target || !e.currentTarget.contains(e.target as Node)) return;
    if ((e.target as HTMLElement).closest("a, button, input, textarea, select, label, summary, [role=button], [contenteditable=true]")) return;
    if (window.getSelection()?.toString()) return;
    setOpen("qty");
  };
  const entries = target ? [
    { key: "material", label: "Material for this qty…", icon: Copy, onSelect: () => setOpen("qty") },
    { key: "edit-material", label: "Edit material…", icon: BrickWall, onSelect: () => setOpen("edit") },
  ] : [];
  const popup = !target || !open ? null : open === "qty" ? (
    <RowMaterialQty rows={target.rows} label={target.label} onClose={() => setOpen(null)} onEdit={() => setOpen("edit")} />
  ) : (
    <MoMaterialEditor mos={target.mos} items={target.items} label={target.label} onClose={() => setOpen(null)} />
  );
  return { on: !!target, onClick, entries, popup };
}

/** What the marks on a row mean — the one place they are spelled out. */
function FlagLegend({ seeMaterial }: { seeMaterial: boolean }) {
  return (
    <div className="explain flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 border-t text-xs text-muted no-print" aria-label="What the marks mean">
      <span className="filter-label">Marks</span>
      <span className="inline-flex items-center gap-1.5"><IconTag kind="needsMo" />needs an MO — waiting for the ERP&apos;s MO number</span>
      <span className="inline-flex items-center gap-1.5"><IconTag kind="split" />split from another row — one MO per row</span>
      <span className="inline-flex items-center gap-1.5"><span className="pill pill-muted">3 closings</span>rows of one closing, added up — ▶ opens them</span>
      {seeMaterial && ENTRY_MATERIAL_STATES.map((m) => (
        <span key={m} className="inline-flex items-center gap-1.5" title={ENTRY_MATERIAL_FLAG[m].text}>
          <span className={`inline-block w-3.5 h-3.5 rounded-sm border-s-4 ${ENTRY_MATERIAL_FLAG[m].swatch}`} aria-hidden />🧱 {MARK_WORDS[m]}
        </span>
      ))}
    </div>
  );
}

/** The table's column count — the full-width rows (a message, a group head) span it. */
const COLS = 10;

// the heads sort and filter the rows like a spreadsheet's (components/SheetHead.tsx)
const SHEET: SheetCols<CloseoutEntryView> = {
  date: (e) => e.dateISO,
  soi: (e) => e.soi,
  bom: (e) => e.bom.boms.join(" / "),
  product: (e) => e.product,
  mo: (e) => e.closeoutMo,
  parent: (e) => e.mo,
  qty: (e) => e.qty,
  by: (e) => e.by,
  status: (e) => e.status,
  notes: (e) => e.notes[0]?.text ?? null,
};

function Row({ e, day, knownSois, canEdit, inGroup, seeMaterial = false }: {
  e: CloseoutEntryView; day: string; knownSois: string[]; canEdit: boolean;
  /** The Plan Tracker's 🧱 is on for this account: the row's colour and its 🧱. */
  seeMaterial?: boolean;
  /** One of the closings under a merged line — framed with it (the Cascade)
   *  and indented, so the line above reads as the total of what follows it;
   *  "last" closes the frame. */
  inGroup?: "child" | "last";
}) {
  const [editing, setEditing] = useState(false);
  const edit = useAction();
  const del = useAction();
  const [confirmDelete, confirmDialog] = useConfirm();
  const what = `${e.closeoutMo || `${e.product} ×${e.qty}`} · ${formatDate(e.dateISO)}`;
  const selfRows = useMemo(() => [e], [e]);
  const mat = useRowMaterial(selfRows, seeMaterial);
  const hasMenu = canEdit || mat.on;
  const row = useRowMenu(() => [
    { heading: what },
    ...mat.entries,
    ...(canEdit ? [
    ...(mat.on ? [{ sep: true } as const] : []),
    { key: "edit", label: "Edit row…", icon: Pencil, onSelect: () => setEditing(true) },
    { sep: true } as const,
    {
      key: "delete", label: "Delete row…", icon: Trash2, danger: true, disabled: del.pending,
      onSelect: async () => {
        const ok = await confirmDelete({
          title: "Delete this Close-out row?",
          body: <>The row leaves the log. What the Plan Tracker shows finished for it waits again under Waiting to close.</>,
          items: [`${what} · ${e.product} ×${e.qty}${e.soi ? ` · ${e.soi}` : ""}`],
          confirmLabel: "Delete row",
          danger: true,
        });
        if (!ok) return;
        const fd = new FormData();
        fd.set("id", String(e.id));
        del.run(deleteCloseoutEntry, fd, "Deleted.");
      },
    }] : []),
  ], `Actions for ${what}`);
  const cell = "p-2 whitespace-nowrap";
  return (
    <>
      <tr
        className={`border-t ${inGroup ? `casc-row ${inGroup === "last" ? "casc-end" : ""}` : "hover:bg-surface-2/60"} ${mat.on ? "cursor-pointer" : ""}`}
        data-material={seeMaterial && e.material ? e.material : undefined}
        title={mat.on ? `${e.material ? `🧱 ${MARK_WORDS[e.material]} · ` : ""}click for the material of these ${e.qty} pcs · right-click to edit it` : undefined}
        onClick={mat.onClick}
        onContextMenu={hasMenu ? (ev) => { if (ev.currentTarget.contains(ev.target as Node)) row.onContextMenu(ev); } : undefined}
      >
        <td className={`${cell} tabnum ltr ${inGroup ? "ps-6" : ""}`}>
          {inGroup ? <span className="inline-flex items-center gap-1 text-muted"><CornerDownRight size={12} className="shrink-0" aria-hidden />{formatDate(e.dateISO)}</span> : formatDate(e.dateISO)}
        </td>
        <td className={cell}><Soi soi={e.soi} link line={resolveLine(e.line)} /></td>
        <td className={`${cell} ltr text-xs font-semibold`} title={bomTitle(e)}>
          <BomValue bom={e.bom} line={e.line} />
        </td>
        <td className={cell}>
          {e.product}
          {e.splitFromId !== null && <IconTag kind="split" className="ms-1.5" title={`Split from row #${e.splitFromId} — one MO per row`} />}
        </td>
        <td className={`${cell} ltr text-xs font-bold`} title={e.closeoutMo ? undefined : "the ERP's MO is not known here — type it once the MO is printed from the ERP"}>
          {e.closeoutMo ? e.closeoutMo : canEdit ? (
            <InlineValue ids={[e.id]} name="closeoutMo" value="" placeholder="SF01/MO/… (Enter)" action={setCloseoutMo} warn={false} hint="Type the ERP's MO number for this closing — Enter saves" />
          ) : (
            <IconTag kind="needsMo" />
          )}
        </td>
        <td className={`${cell} ltr text-xs`} title={e.mo ? undefined : "An old row from before the log was fed by the closings — no closing names its order"}>{e.mo ? <OrderLink mo={e.mo} line={resolveLine(e.line)} /> : <span className="text-muted">—</span>}</td>
        <td className="p-2 text-center tabnum font-extrabold">{e.qty}</td>
        <td className={`${cell} text-xs`}><ByValue names={e.by ? [e.by] : []} /></td>
        <td className="p-2 whitespace-nowrap text-xs align-top"><StatusCell e={e} canEdit={canEdit} /></td>
        <td className="p-2 text-xs min-w-[18rem] max-w-[28rem] align-top">
          <NotesCell e={e} canEdit={canEdit} />
        </td>
        <td className="p-1 text-center whitespace-nowrap no-print">
          {hasMenu && <>{row.button}{row.menu}{confirmDialog}</>}
          {mat.popup}
        </td>
      </tr>
      {editing && (
        <Modal icon={Pencil} tone="closeout" title="Edit a row" sub={`${e.closeoutMo || e.product} · ${formatDate(e.dateISO)}`} onClose={() => setEditing(false)} busy={edit.pending} width="max-w-4xl">
          <form
            onSubmit={(ev) => {
              ev.preventDefault();
              const fd = new FormData(ev.currentTarget);
              fd.set("id", String(e.id));
              fd.set("version", e.version);
              edit.run(updateCloseoutEntry, fd, "Saved.", () => setEditing(false));
            }}
          >
            <ModalSection title="The row">
              <div className="flex flex-wrap items-end gap-2">
                <RowFields e={e} day={day} knownSois={knownSois} disabled={edit.pending} />
              </div>
            </ModalSection>
            <Msg msg={edit.msg} />
            <div className="modal-actions">
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setEditing(false)} disabled={edit.pending}>Cancel</button>
              <button type="submit" className="btn btn-primary btn-sm" disabled={edit.pending}>{edit.pending ? "Saving…" : "Save"}</button>
            </div>
          </form>
        </Modal>
      )}
      {del.msg?.ok === false && (
        <tr className="border-t-0">
          <td colSpan={COLS} className="px-2 pb-3"><Msg msg={del.msg} /></td>
        </tr>
      )}
    </>
  );
}

/**
 * Several closings of the SAME thing, on one line.
 *
 * The tab wrote a row per closing recorded in the daily log (before 10-12), so painting the
 * same order three times in a day left three rows reading identically — and
 * the office typed the ERP's MO into each of them. Here they are one line
 * carrying the total, and the MO and the status typed on it are written to
 * every row underneath, so the MO is typed once.
 *
 * Nothing is merged in the database: the rows keep their own quantities and
 * their links to the daily-log records that wrote them. The line is edited
 * like a row — its notes, its ⋯ menu — and what is done there lands on every
 * row under it; the line opens to show them for a single one.
 */
function MergedRow({ g, day, knownSois, canEdit, seeMaterial = false }: {
  g: CloseoutGroup; day: string; knownSois: string[]; canEdit: boolean; seeMaterial?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const edit = useAction();
  const del = useAction();
  const [confirmDelete, confirmDialog] = useConfirm();
  const head = g.rows[0];
  const ids = g.rows.map((r) => r.id);
  // the notes of every row, newest first — a note typed on the line is kept on its first row
  const notes = useMemo(() => g.rows.flatMap((r) => r.notes).sort((a, b) => b.atISO.localeCompare(a.atISO)), [g.rows]);
  const noted = useMemo(() => ({ ...head, notes }), [head, notes]);
  const what = `${head.closeoutMo || `${head.product} ×${g.qty}`} · ${g.rows.length} closings`;
  // the orders of the closings under the line — usually one
  const parents = useMemo(() => [...new Set(g.rows.map((r) => r.mo).filter((m): m is string => !!m))], [g.rows]);
  // the line's 🧱: one colour for the orders of its closings
  const lineMaterial = useMemo(() => materialOf(g.rows), [g.rows]);
  const mat = useRowMaterial(g.rows, seeMaterial);
  const row = useRowMenu(() => [
    { heading: what },
    ...mat.entries,
    ...(mat.on ? [{ sep: true } as const] : []),
    ...(canEdit ? [{ key: "edit", label: `Edit all ${g.rows.length} rows…`, icon: Pencil, onSelect: () => setEditing(true) }] : []),
    { key: "open", label: open ? "Hide the closings" : "Show the closings", icon: open ? ChevronUp : ChevronDown, onSelect: () => setOpen((v) => !v) },
    ...(canEdit ? [
    { sep: true } as const,
    {
      key: "delete", label: `Delete all ${g.rows.length} rows…`, icon: Trash2, danger: true, disabled: del.pending,
      onSelect: async () => {
        const ok = await confirmDelete({
          title: `Delete the ${g.rows.length} rows of this line?`,
          body: <>The rows leave the log. What the Plan Tracker shows finished for them waits again under Waiting to close.</>,
          items: g.rows.map((r) => `${r.closeoutMo || r.product} · ${formatDate(r.dateISO)} · ×${r.qty}${r.soi ? ` · ${r.soi}` : ""}`),
          confirmLabel: `Delete ${g.rows.length} rows`,
          danger: true,
        });
        if (!ok) return;
        const fd = new FormData();
        fd.set("ids", ids.join(","));
        del.run(deleteCloseoutEntries, fd, "Deleted.");
      },
    }] : []),
  ], `Actions for ${what}`);
  const born = g.rows.every((r) => isBorn(r));
  const parts = g.rows.map((r) => r.qty).join(" + ");
  const cell = "p-2 whitespace-nowrap";
  const toggle = () => setOpen((v) => !v);
  return (
    <>
      <tr
        className={`casc-head ${open ? "is-open" : ""} transition-colors ${mat.on ? "cursor-pointer" : ""}`}
        data-material={seeMaterial ? (lineMaterial ?? undefined) : undefined}
        title={mat.on ? `${lineMaterial ? `🧱 ${MARK_WORDS[lineMaterial]} · ` : ""}click for the material of these ${g.qty} pcs · right-click to edit it` : undefined}
        onClick={mat.onClick}
        onContextMenu={(ev) => { if (ev.currentTarget.contains(ev.target as Node)) row.onContextMenu(ev); }}
      >
        <td className={`${cell} tabnum ltr`}>
          <button
            type="button"
            className="me-1 px-0.5 rounded hover:bg-surface-3"
            onClick={toggle}
            aria-expanded={open}
            title={open ? "Hide the closings" : "Show the closings this line adds up"}
          >
            <span className={`inline-block transition-transform duration-150 ${open ? "rotate-90" : ""}`} aria-hidden>▶</span>
          </button>
          {dayRange(g.rows)}
          <span className="pill pill-muted ms-1.5" title={born ? "Added from what the floor finished (the Plan Tracker; before 10-12 the Daily log)" : "Rows that read the same"}>{g.rows.length} closings{born ? " · floor" : ""}</span>
        </td>
        <td className={cell}><Soi soi={head.soi} link line={resolveLine(head.line)} /></td>
        <td className={`${cell} ltr text-xs font-semibold`}>
          <span className="inline-flex flex-col" title={bomTitle(head)}>
            <BomValue bom={head.bom} line={head.line} />
          </span>
        </td>
        <td className={cell}>
          {head.product}
          {g.rows.some((r) => r.splitFromId !== null) && <IconTag kind="split" className="ms-1.5" title="Has rows split from others — one MO per row" />}
        </td>
        <td className={`${cell} ltr text-xs font-bold`}>
          {head.closeoutMo ? head.closeoutMo : canEdit ? (
            <InlineValue
              ids={ids}
              name="closeoutMo"
              value=""
              placeholder="SF01/MO/… (Enter)"
              action={setCloseoutMo}
              warn={false}
              hint={`Type the ERP's MO once — it is written to all ${g.rows.length} closings on this line`}
            />
          ) : (
            <IconTag kind="needsMo" />
          )}
        </td>
        <td className={`${cell} ltr text-xs`}>
          {parents.length ? (
            <span>
              {parents.map((mo, i) => <Fragment key={mo}>{i > 0 && ", "}<OrderLink mo={mo} line={resolveLine(head.line)} /></Fragment>)}
            </span>
          ) : <span className="text-muted">—</span>}
        </td>
        <td className="p-2 text-center tabnum font-extrabold" title={`${parts} — the closings on this line`}>{g.qty}</td>
        <td className={`${cell} text-xs font-normal`}><ByValue names={[...new Set(g.rows.map((r) => r.by).filter((n): n is string => !!n))]} /></td>
        <td className="p-2 whitespace-nowrap text-xs align-top">
          <StatusCell e={noted} canEdit={canEdit} ids={ids} />
        </td>
        <td className="p-2 text-xs min-w-[18rem] max-w-[28rem] align-top font-normal">
          <NotesCell e={noted} canEdit={canEdit} />
        </td>
        <td className="p-1 text-center whitespace-nowrap no-print">
          {row.button}{row.menu}{confirmDialog}
          {mat.popup}
        </td>
      </tr>
      {editing && (
        <Modal icon={Pencil} tone="closeout" title={`Edit all ${g.rows.length} rows of this line`} sub={`${parts} · each row keeps its own date and quantity`} onClose={() => setEditing(false)} busy={edit.pending} width="max-w-3xl">
          <form
            onSubmit={(ev) => {
              ev.preventDefault();
              const fd = new FormData(ev.currentTarget);
              fd.set("ids", ids.join(","));
              // each row's last change as drawn — a stale modal must not revert a row closed meanwhile
              fd.set("versions", g.rows.map((r) => r.version).join(","));
              edit.run(updateCloseoutGroup, fd, "Saved.", () => setEditing(false));
            }}
          >
            <ModalSection title="What every row of the line shares" hint="Each row keeps its own date and quantity.">
              <div className="flex flex-wrap items-end gap-2">
                <RowFields e={noted} day={day} knownSois={knownSois} disabled={edit.pending} shared />
              </div>
            </ModalSection>
            <Msg msg={edit.msg} />
            <div className="modal-actions">
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setEditing(false)} disabled={edit.pending}>Cancel</button>
              <button type="submit" className="btn btn-primary btn-sm" disabled={edit.pending}>{edit.pending ? "Saving…" : `Save ${g.rows.length} rows`}</button>
            </div>
          </form>
        </Modal>
      )}
      {/* the closings stand in the line's frame right under it; a failed delete's message after them */}
      {open && g.rows.map((e, i) => (
        <Row key={e.id} e={e} day={day} knownSois={knownSois} canEdit={canEdit} inGroup={i === g.rows.length - 1 ? "last" : "child"} seeMaterial={seeMaterial} />
      ))}
      {del.msg?.ok === false && (
        <tr className="border-t-0">
          <td colSpan={COLS} className="px-2 pb-3"><Msg msg={del.msg} /></td>
        </tr>
      )}
    </>
  );
}

/** The rows of the log outside the period on screen — said in the counts
 *  line with the one click that shows them, so nothing reads as lost. */
function useShowAll() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  return () => {
    const p = new URLSearchParams(params.toString());
    p.set("day", "all");
    router.push(`${pathname}?${p}`);
  };
}

export function CloseoutClient({
  entries,
  day,
  knownSois,
  canEditLine,
  totalRows,
  openRows,
  period,
  seeMaterial = false,
}: {
  /** The period picker, first in the log's one filter bar. */
  period?: React.ReactNode;
  entries: CloseoutEntryView[];
  day: string;
  knownSois: string[];
  /** Both lines share the tab; a row is editable with its own line's Close-out right. */
  canEditLine: Record<string, boolean>;
  /** The whole log behind this day — see ElsewhereBanner. */
  totalRows: number;
  openRows: number;
  /** The Plan Tracker's 🧱 is on for this account: each row in its material's colour. */
  seeMaterial?: boolean;
}) {
  // the filters last left on the log reopen on the next visit (this browser,
  // per line) — the first visit opens on the defaults
  const filtersKey = useLineKey("closeout:filters");
  const [storedFilters, setStoredFilters] = useStoredString(filtersKey);
  // the closed / MO / notes filters had no place but the count chips, which
  // are gone: one left stored by an older visit is lifted, never applied unseen
  const filters = useMemo<CloseoutFilters>(
    () => ({ ...parseStoredCloseoutFilters(storedFilters, DEFAULT_CLOSEOUT_FILTERS), closed: "all", mo: "all", notes: "all" }),
    [storedFilters]
  );
  const setFilters = (f: CloseoutFilters) => setStoredFilters(JSON.stringify(f));
  // ?q= (a link to a finding's rows): the search on it, every
  // other filter off — kept like any search the person types
  const params = useSearchParams();
  const askedQ = params.get("q");
  const router = useRouter();
  const pathname = usePathname();
  // applied once: the param leaves the address, so a reload keeps what the person set since
  const applyAskedQ = useEffectEvent((q: string) => {
    setFilters({ ...EMPTY_CLOSEOUT_FILTERS, q });
    const rest = new URLSearchParams(params.toString());
    rest.delete("q");
    router.replace(rest.size ? `${pathname}?${rest}` : pathname, { scroll: false });
  });
  useEffect(() => { if (askedQ) applyAskedQ(askedQ); }, [askedQ]);
  const pick = useCallback((f: CloseoutFilters) => filterCloseoutEntries(visibleCloseoutEntries(entries, f), f), [entries]);
  const picked = useMemo(() => pick(filters), [pick, filters]);
  // the heads sort and filter what the chips leave (components/SheetHead.tsx)
  const sheet = useSheet(picked, SHEET);
  const shown = sheet.rows;
  // the rows that are the same closing read as one line carrying the total;
  // a row split from another sits under it; with no column sorted, the rows
  // of one SOI sit together (whatever their day or item)
  const sorted = !!sheet.state.sort;
  const groups = useMemo(() => groupCloseoutEntries(splitRowsUnderParents(sorted ? shown : clusterBySoi(shown))), [shown, sorted]);
  const showAll = useShowAll();
  const elsewhere = day === "all" ? 0 : Math.max(0, totalRows - entries.length);
  const elsewhereLink = elsewhere > 0 && (
    <button type="button" className="text-brand-ink font-semibold hover:underline" onClick={showAll} title="Show every row not closed yet, whatever day it was logged">
      +{elsewhere} on other days{openRows > 0 ? ` (${openRows} waiting)` : ""} — show all
    </button>
  );
  // the cards: every filter but the product one, so all items stay in view —
  // the products of the line filtered to, or of both lines
  const itemTotals = useMemo(
    () => closeoutItemTotals(
      pick({ ...filters, product: "" }),
      isProductLine(filters.line) ? PRODUCTS_OF[filters.line] : PRODUCT_LINES.flatMap((l) => PRODUCTS_OF[l]),
      filters.product,
    ),
    [pick, filters]
  );
  return (
    <div className="space-y-3">
      {/* one bar: the period, the search and the filters */}
      {/* a filter set or cleared widens or narrows the chips: the top bar is tried again (the search typed is not — its box keeps its width) */}
      <LiftedBar className="toolbar toolbar-row no-print !mb-0">
        {period}
        {entries.length > 0 && <FilterFields entries={entries} filters={filters} onChange={setFilters} />}
        <span className="ms-auto inline-flex items-center gap-2"><TableExport /></span>
      </LiftedBar>
      <CloseoutItemCards totals={itemTotals} selected={filters.product} onPick={(product) => setFilters({ ...filters, product })} periodLabel={closeoutScopeLabel(day)} />
      {entries.length > 0 && picked.length > 0 && elsewhereLink && (
        <div className="text-sm no-print">{elsewhereLink}</div>
      )}
      <section className="bg-surface border rounded-xl overflow-hidden">
        {entries.length === 0 ? (
          <TableEmpty
            title={day === "all" ? "Nothing is waiting to be closed" : singleDayOf(day) ? `Nothing waiting from ${formatDate(singleDayOf(day))}` : `Nothing waiting ${closeoutScopeLabel(day)}`}
            hint="Rows come in from Waiting to close above (transformers: delivered · LV: done) and leave for the Closed dashboard once they are ticked Done."
            action={elsewhereLink || undefined}
          />
        ) : picked.length === 0 ? (
          <TableEmpty
            title={`No row matches these filters${day !== "all" ? ` ${closeoutScopeLabel(day)}` : ""}`}
            hint={day !== "all" ? `The search only covers ${singleDayOf(day) ? "the day" : "the period"} on screen — switch to All days to search every waiting row. A row already closed is on the Closed dashboard.` : "A row already closed on the ERP is on the Closed dashboard."}
            action={filtersChanged(filters) ? <ResetFilters onChange={setFilters} /> : undefined}
            filtered
          />
        ) : (
          <TableFrame sheet={sheet}>
            <table className="table-cards w-full text-sm border-collapse">
              <thead>
                <tr className="text-left">
                  <Th label="Date" col="date" />
                  <Th label="SOI #" full="SOI#" col="soi" />
                  <Th label="BOM" full="The BOM — from the closing recorded on the Plan Tracker, else the SOI's order" col="bom" />
                  <Th label="Product" col="product" />
                  <Th label="MO #" full="MO#" hint="the ERP's MO number — typed once the MO is printed from the ERP" col="mo" />
                  <Th label="Parent MO" hint="The order (PF01/MO/…) of the closing the row came from — Close-out makes the row's MO under it" col="parent" />
                  <Th label="Qty" unit="pcs" full="QTY" center col="qty" />
                  <Th label="By" hint="Who recorded the closing the row came from, on the floor" col="by" />
                  <Th label="Status" hint={<><Check size={12} className="inline -mt-0.5" aria-hidden /> Done · <X size={12} className="inline -mt-0.5" aria-hidden /> Cancelled — cancelling needs a note first</>} col="status" />
                  <Th label="Notes" hint="What the ERP said and what was done — one note at a time, newest first; click a note to rewrite it, the line under it to add one" col="notes" />
                  <Th label={<span className="sr-only">Actions</span>} full="Actions" className="no-print" />
                </tr>
              </thead>
              <tbody>
                {groups.map((g) => {
                  const can = !!canEditLine[g.rows[0].line];
                  return g.rows.length === 1 ? (
                    <Row key={g.rows[0].id} e={g.rows[0]} day={day} knownSois={knownSois} canEdit={can} seeMaterial={seeMaterial} />
                  ) : (
                    <MergedRow key={g.key} g={g} day={day} knownSois={knownSois} canEdit={can} seeMaterial={seeMaterial} />
                  );
                })}
              </tbody>
            </table>
          </TableFrame>
        )}
        {shown.length > 0 && <FlagLegend seeMaterial={seeMaterial} />}
      </section>
    </div>
  );
}
