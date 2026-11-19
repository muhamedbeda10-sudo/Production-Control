"use client";

import { Fragment, useState } from "react";
import { WORKER_GROUPS } from "@/lib/domain/workerSections";
import { ALL_DEPARTMENTS, LIMIT_PERIODS, PERIOD_LABEL, rulesOverlap, type LimitBasis, type LimitPeriod } from "@/lib/domain/consumableLimits";
import { NEAR_RATIO } from "@/lib/domain/consumableMonthly";
import type { CatalogueItemDTO, LimitDTO, LimitStandingView } from "@/lib/server/consumableLimits";
import { deleteConsumableLimit, saveCatalogueItem, saveConsumableLimit } from "@/app/consumables/catalogueActions";
import { ActionMsg as Msg, useConsumableAction as useAction } from "@/components/consumablesUi";
import { Modal, ModalSection } from "@/components/Modal";
import { Field } from "@/components/primitives";
import { TableFrame, Th, useRowMenu } from "@/components/DataTable";
import { Meter } from "@/components/Meter";
import { IconTag } from "@/components/Badge";
import { AlertTriangle, Package, Pencil, Plus, Gauge } from "lucide-react";

// An item's limits, opened from its row on the CONSUMABLES log: each limit,
// one line per limit, and where it stands right now in its own window (this
// month, this quarter …). An "each department" or "per worker" limit is every
// department's own number, so its line adds them up and opens onto each
// department's standing. consumables.edit adds an item to the catalogue,
// changes or retires it, and adds, changes or removes its limits; every
// change is kept (ConsumableCatalogueChange).

type Departments = { sections: { code: string; label: string; group: string }[]; custom: string[] };

const F = "px-2 py-1.5 text-sm font-semibold";
const fmt = (n: number) => (Number.isInteger(n) ? n.toLocaleString("en") : n.toLocaleString("en", { maximumFractionDigits: 3 }));
const round3 = (n: number) => Math.round(n * 1000) / 1000;

const BASIS_LABEL: Record<LimitBasis, string> = { pool: "Shared", each: "Each department", person: "Per worker" };
const BASIS_HINT: Record<LimitBasis, string> = {
  pool: "One number for all the departments picked together",
  each: "Every department picked has the whole number to itself",
  person: "The number per worker, times each department's workers on the workers list",
};

/** Where a limit stands now, in four words. */
type LimitState = "over" | "near" | "ok" | "idle";
const STATE_LABEL: Record<LimitState, string> = { over: "Over", near: "Close", ok: "Within", idle: "Not used" };
const STATE_PILL: Record<LimitState, string> = { over: "pill-bad", near: "pill-warn", ok: "pill-ok", idle: "pill-muted" };
const STATE_TONE: Record<LimitState, string> = { over: "var(--bad-fg)", near: "var(--warn-fg)", ok: "var(--ok-fg)", idle: "var(--border-strong)" };

function stateOf(s: LimitStandingView | undefined): LimitState {
  if (!s || s.used <= 0) return "idle";
  if (s.over > 0) return "over";
  if (s.worstRatio >= NEAR_RATIO - 1e-9) return "near";
  return "ok";
}
const ratioState = (used: number, limit: number): LimitState =>
  used <= 0 ? "idle" : used > limit + 1e-9 ? "over" : used >= limit * NEAR_RATIO - 1e-9 ? "near" : "ok";

/** Used against the limit: the bar fills to the limit; past it, the bar is
 *  full and red, and the figure says by how much. */
function Bar({ used, limit, state }: { used: number; limit: number; state: LimitState }) {
  const ratio = limit > 0 ? used / limit : 0;
  return <Meter value={ratio} color={STATE_TONE[state]} />;
}

function StatePill({ state }: { state: LimitState }) {
  return <span className={`pill ${STATE_PILL[state]} whitespace-nowrap`}>{state === "over" && <AlertTriangle size={11} aria-hidden />}{STATE_LABEL[state]}</span>;
}

function ItemForm({ item, onDone, departments, defaultName = "" }: { item?: CatalogueItemDTO; onDone: () => void; departments?: Departments; defaultName?: string }) {
  const save = useAction();
  // a new item takes its limit in the same form — how much, how often, for
  // which departments and how it counts — so it is set in one go
  const [withLimit, setWithLimit] = useState(!item);
  const [all, setAll] = useState(false);
  return (
    <form
      onSubmit={(ev) => {
        ev.preventDefault();
        const fd = new FormData(ev.currentTarget);
        if (item) fd.set("id", String(item.id));
        if (!item) {
          fd.set("withLimit", withLimit ? "true" : "false");
          fd.set("allDepartments", all ? "true" : "false");
        }
        save.run(saveCatalogueItem, fd, item ? "Saved." : withLimit ? "Added to the catalogue with its limit." : "Added to the catalogue.", onDone);
      }}
    >
      <ModalSection title="The item">
      <div className="flex flex-wrap items-end gap-2">
      <Field label="Code" className="w-44"><input type="text" name="code" defaultValue={item?.code ?? ""} maxLength={60} placeholder="C-CON-…" className={`${F} ltr w-full`} disabled={save.pending} /></Field>
      <Field label="Name" className="w-full sm:w-72"><input type="text" name="name" defaultValue={item?.name ?? defaultName} maxLength={120} required className={`${F} w-full`} disabled={save.pending} autoFocus /></Field>
      <Field label="Unit" className="w-20"><input type="text" name="uom" defaultValue={item?.uom ?? "PC"} maxLength={12} className={`${F} w-full`} disabled={save.pending} /></Field>
      <Field label="Remark" className="w-full sm:w-56"><input type="text" name="remark" defaultValue={item?.remark ?? ""} maxLength={200} className={`${F} w-full`} disabled={save.pending} /></Field>
      {item && (
        <Field label="In use" className="w-32">
          <select name="active" defaultValue={item.active ? "true" : "false"} className={`${F} w-full`} disabled={save.pending}>
            <option value="true">Active</option>
            <option value="false">Retired</option>
          </select>
        </Field>
      )}
      </div>
      </ModalSection>
      {!item && departments && (
        <ModalSection title="Its limit">
        <div className="space-y-2">
          <label className="inline-flex items-center gap-1.5 text-sm font-bold cursor-pointer">
            <input type="checkbox" checked={withLimit} onChange={(e) => setWithLimit(e.target.checked)} disabled={save.pending} />
            Give it a limit
          </label>
          {withLimit && <LimitFields departments={departments} all={all} setAll={setAll} busy={save.pending} />}
          {!withLimit && <p className="explain text-xs text-muted">No limit — anything handed out of it is only logged. Limits can be added to the item later.</p>}
        </div>
        </ModalSection>
      )}
      <Msg msg={save.msg} />
      <div className="modal-actions">
        <button type="button" className="btn btn-sm btn-ghost" onClick={onDone} disabled={save.pending}>Cancel</button>
        <button type="submit" className="btn btn-primary btn-sm" disabled={save.pending}>{item ? "Save" : "Add item"}</button>
      </div>
    </form>
  );
}

/** The limit's own fields — quantity, how often, how it counts, which
 *  departments — shared by the limit form and the add-item form. */
function LimitFields({ limit, departments, all, setAll, busy }: {
  limit?: LimitDTO; departments: Departments; all: boolean; setAll: (v: boolean) => void; busy: boolean;
}) {
  const picked = new Set(limit && limit.departments !== ALL_DEPARTMENTS ? limit.departments : []);
  return (
    <>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Quantity" className="w-24">
          <input type="number" name="qty" inputMode="decimal" step="0.001" min="0.001" required defaultValue={limit?.qty ?? ""} className={`${F} ltr tabnum w-full`} disabled={busy} />
        </Field>
        <Field label="How often" className="w-44">
          <select name="period" defaultValue={limit?.period ?? "month"} className={`${F} w-full`} disabled={busy}>
            {LIMIT_PERIODS.map((p) => <option key={p} value={p}>{PERIOD_LABEL[p as LimitPeriod]}</option>)}
          </select>
        </Field>
        <Field label="The quantity is" className="w-80">
          <select name="basis" defaultValue={limit?.basis ?? "each"} className={`${F} w-full`} disabled={busy}>
            <option value="each">Each department its own</option>
            <option value="pool">Shared by the departments picked</option>
            <option value="person">Per worker (× the department&apos;s workers)</option>
          </select>
        </Field>
      </div>
      <div className="space-y-1">
        <label className="inline-flex items-center gap-1.5 text-sm font-bold cursor-pointer">
          <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} disabled={busy} />
          All departments
        </label>
        {!all && (
          <div className="space-y-1">
            {WORKER_GROUPS.map((g) => (
              <div key={g.key} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="text-[11px] font-bold text-muted uppercase tracking-wide w-24">{g.label}</span>
                {departments.sections.filter((s) => s.group === g.key).map((s) => (
                  <label key={s.code} className="inline-flex items-center gap-1 text-sm cursor-pointer">
                    <input type="checkbox" name="departments" value={s.code} defaultChecked={picked.has(s.code)} disabled={busy} />
                    {s.label}
                  </label>
                ))}
              </div>
            ))}
            {departments.custom.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="text-[11px] font-bold text-muted uppercase tracking-wide w-24">Other</span>
                {departments.custom.map((d) => (
                  <label key={d} className="inline-flex items-center gap-1 text-sm cursor-pointer">
                    <input type="checkbox" name="departments" value={d} defaultChecked={picked.has(d)} disabled={busy} />
                    {d}
                  </label>
                ))}
              </div>
            )}
          </div>
        )}
        <p className="text-[11px] text-muted">
          <b>Each its own</b>: every department picked gets the whole number. <b>Shared</b>: the departments picked use one number between them.
          <b> Per worker</b>: the number times each department&apos;s workers on the workers list becomes that department&apos;s limit.
        </p>
      </div>
    </>
  );
}

function LimitForm({ itemId, limit, departments, onDone }: { itemId: number; limit?: LimitDTO; departments: Departments; onDone: () => void }) {
  const save = useAction();
  const del = useAction();
  const [all, setAll] = useState(limit?.departments === ALL_DEPARTMENTS);
  const busy = save.pending || del.pending;
  return (
    <form
      className="space-y-2"
      onSubmit={(ev) => {
        ev.preventDefault();
        const fd = new FormData(ev.currentTarget);
        fd.set("itemId", String(itemId));
        if (limit) fd.set("id", String(limit.id));
        fd.set("allDepartments", all ? "true" : "false");
        save.run(saveConsumableLimit, fd, limit ? "Saved." : "Limit added.", onDone);
      }}
    >
      <ModalSection title="The limit">
      <LimitFields limit={limit} departments={departments} all={all} setAll={setAll} busy={busy} />
      </ModalSection>
      <Msg msg={save.msg ?? del.msg} />
      <div className="modal-actions">
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>{limit ? "Save limit" : "Add limit"}</button>
        {limit && (
          <button
            type="button" className="btn btn-sm btn-danger" disabled={busy}
            onClick={() => {
              if (!confirm(`Remove this limit (${limit.qty} ${PERIOD_LABEL[limit.period]} · ${limit.departmentsLabel})?`)) return;
              const fd = new FormData();
              fd.set("id", String(limit.id));
              del.run(deleteConsumableLimit, fd, "Removed.", onDone);
            }}
          >
            Remove
          </button>
        )}
        <button type="button" className="btn btn-sm btn-ghost" onClick={onDone} disabled={busy}>Cancel</button>
      </div>
    </form>
  );
}

/** Every department's own standing under an "each" or per-worker limit. */
function DepartmentBreakdown({ s, uom, basis }: { s: LimitStandingView; uom: string; basis: LimitBasis }) {
  return (
    <ul className="grid gap-x-6 gap-y-2 sm:grid-cols-2 xl:grid-cols-3">
      {s.departments.map((d) => {
        const st = ratioState(d.used, d.limit);
        return (
          <li key={d.department} className="min-w-0">
            <div className="flex items-baseline gap-2 text-xs">
              <span className="font-semibold truncate min-w-0 flex-1" title={d.label}>{d.label}</span>
              <span className="tabnum whitespace-nowrap"><b style={{ color: st === "over" ? "var(--bad-fg)" : undefined }}>{fmt(d.used)}</b> / {fmt(d.limit)} {uom}</span>
            </div>
            <Bar used={d.used} limit={d.limit} state={st} />
            {basis === "person" && d.workers !== null && (
              <div className="text-[11px] text-muted">{d.workers > 0 ? `${d.workers} worker${d.workers === 1 ? "" : "s"} on the list` : "no one on the workers list — counted as one"}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** One limit's line: the number, how it counts, for whom, and where it stands now. */
function LimitCells({ l, s, uom, open, toggle }: { l: LimitDTO; s: LimitStandingView | undefined; uom: string; open: boolean; toggle: () => void }) {
  const state = stateOf(s);
  const split = !!s && s.departments.length > 0;
  const left = s ? round3(s.limit - s.used) : null;
  return (
    <>
      <td className="p-2 whitespace-nowrap">
        <span className="tabnum font-extrabold">{fmt(l.qty)}</span> <span className="text-xs text-muted">{uom}</span>
        <div className="text-xs text-muted">{PERIOD_LABEL[l.period]}</div>
      </td>
      <td className="p-2"><span className="pill pill-muted whitespace-nowrap" title={BASIS_HINT[l.basis]}>{BASIS_LABEL[l.basis]}</span></td>
      <td className="p-2 text-xs max-w-[16rem]">{l.departmentsLabel}</td>
      <td className="p-2 min-w-[11rem]">
        {s ? (
          <>
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <span className="text-muted whitespace-nowrap">{s.windowLabel}</span>
              <span className="tabnum whitespace-nowrap"><b style={{ color: state === "over" ? "var(--bad-fg)" : undefined }}>{fmt(s.used)}</b> / {fmt(s.limit)}</span>
            </div>
            <Bar used={s.used} limit={s.limit} state={split ? ratioState(s.used, s.limit) : state} />
            {split && (
              <button type="button" className="text-[11px] text-muted hover:text-foreground mt-0.5 no-print" onClick={toggle} aria-expanded={open}>
                {open ? "▾" : "▸"} {s.departments.length} department{s.departments.length === 1 ? "" : "s"}
                {s.over > 0 ? <b className="text-bad-fg"> · {s.over} over</b> : null}
              </button>
            )}
          </>
        ) : <span className="text-xs text-muted">—</span>}
      </td>
      <td className="p-2 text-right tabnum whitespace-nowrap">
        {left === null ? "—" : split ? <span className="text-xs text-muted" title="Every department has its own number — see each one">by department</span>
          : <b style={{ color: left < 0 ? "var(--bad-fg)" : undefined }}>{fmt(left)}</b>}
      </td>
      <td className="p-2"><StatePill state={state} /></td>
    </>
  );
}

/** A line's ⋯ menu (and right-click): its limit, and the item's own actions. */
function RowActions({ name, limitId, onEdit }: { name: string; limitId?: number; onEdit: (what: Editing) => void }) {
  const menu = useRowMenu(() => [
    { heading: name },
    ...(limitId !== undefined ? [{ key: "edit-limit", label: "Edit this limit…", icon: Pencil, onSelect: () => onEdit(limitId) }] : []),
    { key: "add-limit", label: "Add a limit…", icon: Plus, onSelect: () => onEdit("new-limit") },
    { sep: true } as const,
    { key: "edit-item", label: "Edit the item…", icon: Package, onSelect: () => onEdit("item") },
  ], `Actions for ${name}`);
  return <td className="p-2 text-center no-print" onContextMenu={menu.onContextMenu}>{menu.button}{menu.menu}</td>;
}

type Editing = "item" | "new-limit" | number;

function ItemRows({ item, standings, canEdit, onEdit }: { item: CatalogueItemDTO; standings: Record<number, LimitStandingView>; canEdit: boolean; onEdit: (what: Editing) => void }) {
  const [open, setOpen] = useState<Set<number>>(new Set());
  const toggle = (id: number) => setOpen((o) => { const n = new Set(o); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  // the item's cells run down its limits' lines and any department list opened under them
  const hasBreakdown = (id: number) => open.has(id) && (standings[id]?.departments.length ?? 0) > 0;
  const span = Math.max(1, item.limits.length + item.limits.filter((l) => hasBreakdown(l.id)).length);
  // limits that cover a department twice — each holds on its own
  const overlapping = item.limits.some((a, i) => item.limits.slice(i + 1).some((b) => rulesOverlap(a, b)));
  const cols = canEdit ? 9 : 8;

  const itemCells = (
    <>
      <td className="p-2 align-top" rowSpan={span}>
        <div className="font-semibold">
          {item.name}
          {!item.active && <IconTag kind="retired" className="ms-1.5" />}
        </div>
        <div className="text-xs text-muted ltr">{item.code ?? "no code"}</div>
        {item.remark && <div className="text-xs text-muted">{item.remark}</div>}
        {overlapping && (
          <IconTag kind="bothLimits" className="mt-1" title="Both limits apply — two of its limits cover the same department. A hand-out must fit each of them, or it needs a reason." />
        )}
      </td>
      <td className="p-2 align-top text-xs font-bold" rowSpan={span}>{item.uom}</td>
    </>
  );

  return (
    <Fragment>
      {item.limits.length === 0 ? (
        <tr className={`border-t ${item.active ? "" : "opacity-60"}`}>
          {itemCells}
          <td className="p-2 text-xs text-muted" colSpan={6}>No limit — what is handed out of it is logged, nothing holds it back.</td>
          {canEdit && <RowActions name={item.name} onEdit={onEdit} />}
        </tr>
      ) : item.limits.map((l, k) => (
        <Fragment key={l.id}>
          <tr className={`${k === 0 ? "border-t" : ""} ${item.active ? "" : "opacity-60"}`}>
            {k === 0 && itemCells}
            <LimitCells l={l} s={standings[l.id]} uom={item.uom} open={open.has(l.id)} toggle={() => toggle(l.id)} />
            {canEdit && <RowActions name={item.name} limitId={l.id} onEdit={onEdit} />}
          </tr>
          {hasBreakdown(l.id) && (
            <tr className="bg-surface-2/60">
              <td colSpan={cols - 2} className="p-3">
                <DepartmentBreakdown s={standings[l.id]} uom={item.uom} basis={l.basis} />
              </td>
            </tr>
          )}
        </Fragment>
      ))}
    </Fragment>
  );
}

/**
 * An item's limits, opened from its row on the Consumables log: each limit,
 * where it stands now in its own window, and — for consumables.edit — adding,
 * changing or removing a limit, or changing the item. An item that is not in
 * the catalogue yet is added to it here, with its limit; the hand-outs of it
 * already entered are counted from then on.
 */
export function ItemLimitsDialog({ item, name, standings, departments, canEdit, onClose }: {
  /** The catalogue item; null when the row's item is not in the catalogue. */
  item: CatalogueItemDTO | null;
  /** The row's item as it reads on the log. */
  name: string;
  standings: Record<number, LimitStandingView>;
  departments: Departments;
  canEdit: boolean;
  onClose: () => void;
}) {
  const [editing, setEditing] = useState<Editing | null>(null);
  const back = () => setEditing(null);
  const title = !item ? name : editing === "item" ? `Edit ${item.name}` : editing === "new-limit" ? `Add a limit to ${item.name}` : editing !== null ? `Edit a limit of ${item.name}` : item.name;
  return (
    <Modal icon={Gauge} tone="material" title={title} sub={item ? [item.code, item.uom, item.active ? null : "retired"].filter(Boolean).join(" · ") : "Not in the catalogue — no limit counts it"} onClose={onClose} width="max-w-5xl">
      {!item ? (
        canEdit ? (
          <div className="space-y-2">
            <p className="text-sm text-muted">Add it to the catalogue with its limit — its hand-outs on the log are counted against it from then on.</p>
            <ItemForm departments={departments} defaultName={name} onDone={onClose} />
          </div>
        ) : <p className="text-sm text-muted">Adding it to the catalogue and setting its limit needs the “Consumables” permission.</p>
      ) : editing === "item" ? <ItemForm item={item} onDone={back} />
        : editing === "new-limit" ? <LimitForm itemId={item.id} departments={departments} onDone={back} />
        : editing !== null ? <LimitForm itemId={item.id} limit={item.limits.find((l) => l.id === editing)} departments={departments} onDone={back} />
        : (
          <div className="space-y-2">
            <TableFrame>
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="text-left">
                    <Th label="Item" />
                    <Th label="Unit" />
                    <Th label="Limit" hint="How much, how often — months run Jan–Mar, Apr–Jun … for every 3 months" />
                    <Th label="Counted" full="How the number counts" hint="Shared: one number for the departments together · Each department: every department the whole number · Per worker: the number times each department's workers" />
                    <Th label="For" full="The departments it covers" />
                    <Th label="Now" full="Used in the current window" hint="This month, or the months of a longer limit so far. An each-department or per-worker limit adds its departments up — open it to see each one." />
                    <Th label="Left" num className="text-right" hint="What can still be handed out before the limit" />
                    <Th label="Status" hint={`Over: past the number · Close: ${Math.round(NEAR_RATIO * 100)}% or more · Within · Not used. An each-department or per-worker limit takes its fullest department.`} />
                    {canEdit && <Th label="" className="no-print w-10" />}
                  </tr>
                </thead>
                <tbody>
                  <ItemRows item={item} standings={standings} canEdit={canEdit} onEdit={setEditing} />
                </tbody>
              </table>
            </TableFrame>
            {canEdit ? (
              <div className="flex flex-wrap justify-end gap-2">
                <button type="button" className="btn btn-sm btn-secondary" onClick={() => setEditing("item")}>Edit the item</button>
                <button type="button" className="btn btn-sm btn-primary" onClick={() => setEditing("new-limit")}>+ Add a limit</button>
              </div>
            ) : <p className="text-xs text-muted">Changing the limits needs the “Consumables” permission.</p>}
          </div>
        )}
    </Modal>
  );
}
