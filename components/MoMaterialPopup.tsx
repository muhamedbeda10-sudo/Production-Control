"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BrickWall, X } from "lucide-react";
import { useLeaveGuard } from "@/components/useUnsaved";
import { Modal } from "@/components/Modal";
import { Meter } from "@/components/Meter";
import { Select, Tabs } from "@/components/primitives";
import { FilterSelect } from "@/components/FilterControls";
import { TableFrame, Th } from "@/components/DataTable";
import { materialCodesAction, moMaterialAction, setMoMaterialAction } from "@/app/tracker/materialActions";
import { ENTRY_MATERIAL_FLAG, extraCodeError, specError, specLinesOf, versusBom, type EntryLineIn, type EntryMaterialState } from "@/lib/domain/moMaterial";
import { formatDateTime, formatQty, formatPercent } from "@/lib/domain/format";
import { round3 } from "@/lib/domain/material";
import type { MoMaterialEntryView, MoMaterialItemView, MoMaterialView } from "@/lib/server/moMaterial";
import { IconTag } from "@/components/Badge";

// The monthly Plan Tracker's 🧱: the material an MO's part takes, per unit —
// set for one MO, or for every MO of a BOM at once from the BOM's row, and
// changed at will. A closed quantity keeps, apart, the material it was
// closed with (the "Closed" list here and the Material tab), whatever the
// figures become after. A click opens a popup with the parts and a card per
// material; a part's own window has its MOs, its figures and its closings.
// The Material tab, the trace and the 3D model open the window to read only
// (MoMaterialWindow).

type Loaded = { view: MoMaterialView; canEnter: boolean };
type Part = MoMaterialItemView;

export function useMaterial(mos: readonly string[], items: readonly string[]) {
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  const keyMos = mos.join(",");
  const keyItems = items.join(",");
  useEffect(() => {
    let live = true;
    moMaterialAction({ mos: keyMos.split(","), items: keyItems.split(",").filter(Boolean) }).then((r) => {
      if (!live) return;
      if (r.ok) { setData({ view: r.data.view, canEnter: r.data.canEnter }); setError(""); } else setError(r.error);
    }).catch(() => live && setError("Could not read the material — try again."));
    return () => { live = false; };
  }, [keyMos, keyItems, tick]);
  return { data, error, reload: () => setTick((t) => t + 1) };
}

/** The brick itself in the colour of the material set — green every BOM
 *  material, yellow some, red none; muted with nothing to read. */
export function MaterialBrick({ state, size = 16 }: { state: EntryMaterialState | null; size?: number }) {
  return <BrickWall size={size} aria-hidden className={state ? ENTRY_MATERIAL_FLAG[state].ink : "text-muted"} />;
}

/** What the 🧱's colour says. */
export const MARK_WORDS: Record<EntryMaterialState, string> = {
  ok: "every BOM material set",
  partial: "some BOM materials set, some not",
  missing: "no material set yet",
};

export const pct = (v: number | null) => (v === null ? "—" : `${v > 0 ? "+" : ""}${formatPercent(v)}`);
export const pctPill = (v: number | null) => (v === null ? "" : v > 0.05 ? "pill-bad" : v < -0.05 ? "pill-warn" : "pill-ok");
const NO_ANSWER = "No answer from the server — check the connection and try again.";
const KEEP_NOTE = "A change applies to what is still open — a quantity closed keeps the material it was closed with.";
const shownText = (value: number | null) => (value === null ? "" : String(value));

/** A typed figure as a line to save: a number, null when emptied (cleared), undefined when not a number. */
function typedValue(text: string): number | null | undefined {
  const t = text.trim();
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : undefined;
}

/** The plan, what is closed and what is still open, for a part's MOs. */
function partFigures(it: Part) {
  const plan = round3(it.orders.reduce((n, o) => n + o.planned, 0));
  const closed = round3(it.orders.reduce((n, o) => n + o.closedQty, 0));
  const cut = round3(it.orders.reduce((n, o) => n + o.cut, 0));
  return { plan, closed, cut, open: round3(Math.max(0, plan - closed)) };
}

/** "PF01/MO/1 0.5 · PF01/MO/2 not set" — each MO's figure, for a mixed one. */
const perMoWords = (orders: readonly { mo: string }[], values: readonly (number | null)[]) =>
  orders.map((o, n) => `${o.mo} ${values[n] === null || values[n] === undefined ? "not set" : formatQty(values[n]!)}`).join(" · ");

/** The 🧱 beside an MO or a BOM: the popup on a click, a part's window from it. */
export function MoMaterialButton({ mos, items, label, state = null, className = "" }: {
  mos: string[]; items: string[]; label: string; className?: string;
  /** The material set so far: green every BOM material, red none, yellow some (combineMaterialStates). */
  state?: EntryMaterialState | null;
}) {
  const [open, setOpen] = useState(false);
  if (items.length === 0 || mos.length === 0) return null;
  const many = mos.length > 1;
  // a click inside the popups (portals: React bubbles their events up here)
  // never reaches a row that toggles on a click
  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();
  return (
    <span className="inline-flex" onClick={stop} onContextMenu={stop}>
      <button
        type="button"
        className={`no-print inline-flex min-h-6 min-w-6 items-center justify-center rounded px-0.5 py-0.5 hover:bg-brand-light/40 ${className}`}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        aria-label={`${many ? `Material of ${label} — set the figures for all its MOs at once` : `Material of ${label} — its figures per unit and what was closed`}${state ? ` · ${MARK_WORDS[state]}` : ""}`}
        title={`Material of ${label}${state ? ` — ${MARK_WORDS[state]}` : ""}`}
      ><MaterialBrick state={state} /></button>
      {open && <MoMaterialEditor mos={mos} items={items} label={label} onClose={() => setOpen(false)} />}
    </span>
  );
}

/** The 🧱's popup, opened from the Plan Tracker's 🧱: the materials popup, a part's window from it,
 *  the figures set as on the Plan Tracker. The page reads its marks again
 *  on close when a figure was saved. */
export function MoMaterialEditor({ mos, items, label, onClose }: { mos: string[]; items: string[]; label: string; onClose: () => void }) {
  // "summary": the popup · otherwise the window, on that component
  const [at, setAt] = useState<{ at: "summary" } | { at: "entry"; item: string }>({ at: "summary" });
  const router = useRouter();
  // a figure saved changes the mark — the sheet reads it again on close
  const changed = useRef(false);
  const closeAll = () => { onClose(); if (changed.current) { changed.current = false; router.refresh(); } };
  const saved = () => { changed.current = true; };
  return at.at === "summary"
    ? <MaterialSummary mos={mos} items={items} label={label} onOpen={(item) => setAt({ at: "entry", item })} onClose={closeAll} onSaved={saved} />
    : <MaterialDialog mos={mos} items={items} label={label} start={at.item} onClose={closeAll} onBack={() => setAt({ at: "summary" })} onSaved={saved} />;
}

/** The popup on a click: the parts on top (plan, closed — a click
 *  opens one's own window), then a card per MATERIAL with the parts that
 *  take it inside — each with its BOM / unit and the actual per unit its MOs
 *  take now, to change for whoever sets material. A part can be added to any
 *  material, and a material not on the BOM added with the parts made from
 *  it. A figure changed is saved on every MO of its part here. */
function MaterialSummary({ mos, items, label, onOpen, onClose, onSaved }: { mos: string[]; items: string[]; label: string; onOpen: (item: string) => void; onClose: () => void; onSaved: () => void }) {
  const { data, error, reload } = useMaterial(mos, items);
  // one order's popup links to its parts on the transformer in 3D
  // "item|code" → what was typed over the figure
  const [values, setValues] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  // materials added here, each with the parts put on it (not saved until Save)
  const [added, setAdded] = useState<{ code: string; name: string; items: string[] }[]>([]);
  const [newCode, setNewCode] = useState("");
  const [codes, setCodes] = useState<{ code: string; name: string }[] | null>(null);
  const loadCodes = () => { if (codes === null) { setCodes([]); materialCodesAction().then((r) => r.ok && setCodes(r.data)).catch(() => undefined); } };
  const view = data?.view;
  const parts = (view?.items ?? []).map((it) => {
    const extras = added.filter((a) => a.items.includes(it.item)).map(({ code, name }) => ({ code, name }));
    return { it, lines: specLinesOf({ bomLines: it.bom?.lines ?? [], orders: it.orders }, extras) };
  });
  // the filters: a part, and a material (each a dropdown that opens on hover)
  const [onlyPart, setOnlyPart] = useState("");
  const [onlyCode, setOnlyCode] = useState("");
  // the materials, in the order the parts first name them, then the ones added here
  const materials: { code: string; name: string; uom: string }[] = [];
  for (const p of parts) for (const l of p.lines) if (!materials.some((m) => m.code === l.code)) materials.push({ code: l.code, name: l.name, uom: l.uom });
  for (const a of added) if (!materials.some((m) => m.code === a.code)) materials.push({ code: a.code, name: a.name, uom: "" });
  const textOf = (item: string, code: string, value: number | null) => values[`${item}|${code}`] ?? shownText(value);
  // the figures typed that differ from what the part's MOs have now
  const changes = parts.map((p) => ({
    p,
    lines: p.lines.flatMap((l) => {
      const typed = values[`${p.it.item}|${l.code}`];
      if (typed === undefined) return [];
      if (l.mixed ? typed.trim() === "" : typed.trim() === shownText(l.value)) return [];
      return [{ code: l.code, text: typed, onBom: l.onBom, name: l.name }];
    }),
  })).filter((c) => c.lines.length > 0);
  // figures typed or materials added and not saved: Close, Escape and opening a part ask first (audit UI2-2)
  const { guard, dialog: leaveDialog } = useLeaveGuard((changes.length > 0 || added.some((a) => a.items.length > 0)) && "The material figures typed here");
  const isAdded = (item: string, code: string) => added.some((a) => a.code === code && a.items.includes(item));
  // a material's rows: the parts that take it (only the part filtered on, when one is)
  const rowsOf = (code: string) => parts.flatMap((p) => { const l = p.lines.find((x) => x.code === code); return l && (!onlyPart || p.it.item === onlyPart) ? [{ ...p, l }] : []; });
  const shown = materials.filter((m) => (!onlyCode || m.code === onlyCode) && (!onlyPart || rowsOf(m.code).length > 0 || added.some((a) => a.code === m.code && a.items.length === 0)));

  const addMaterial = () => {
    const code = newCode.trim().toUpperCase();
    const bad = extraCodeError(code);
    if (bad) { setMsg({ ok: false, text: bad }); return; }
    if (materials.some((m) => m.code === code)) { setMsg({ ok: false, text: `${code} is already here — add the parts in its card.` }); return; }
    setAdded((a) => [...a, { code, name: codes?.find((c) => c.code === code)?.name ?? "", items: [] }]);
    setNewCode("");
    setMsg(null);
  };
  const addPart = (code: string, name: string, item: string) => {
    if (!item) return;
    setMsg(null);
    setAdded((a) => a.some((x) => x.code === code)
      ? a.map((x) => (x.code === code && !x.items.includes(item) ? { ...x, items: [...x.items, item] } : x))
      : [...a, { code, name, items: [item] }]);
  };
  const dropPart = (code: string, item: string) => {
    setAdded((a) => a.map((x) => (x.code === code ? { ...x, items: x.items.filter((i) => i !== item) } : x)));
    setValues((v) => { const n = { ...v }; delete n[`${item}|${code}`]; return n; });
  };
  const dropMaterial = (code: string) => {
    setAdded((a) => a.filter((x) => x.code !== code));
    setValues((v) => Object.fromEntries(Object.entries(v).filter(([k]) => !k.endsWith(`|${code}`))));
  };

  const save = () => {
    setMsg(null);
    // every part checked before any is saved: a figure that is not a number saves nothing
    const ready: { p: (typeof changes)[number]["p"]; typed: EntryLineIn[]; names: Record<string, string> }[] = [];
    for (const { p, lines } of changes) {
      const typed: EntryLineIn[] = [];
      for (const l of lines) {
        const v = typedValue(l.text);
        if (v === undefined) { setMsg({ ok: false, text: `${p.it.product}: ${l.code} is not a number — nothing was saved.` }); return; }
        typed.push({ code: l.code, value: v });
      }
      const err = specError(typed);
      if (err) { setMsg({ ok: false, text: `${p.it.product}: ${err} Nothing was saved.` }); return; }
      ready.push({ p, typed, names: Object.fromEntries(lines.filter((l) => !l.onBom && l.name).map((l) => [l.code, l.name])) });
    }
    start(async () => {
      const done: string[] = [];
      const savedItems: string[] = [];
      for (const { p, typed, names } of ready) {
        const r = await setMoMaterialAction({ mos: p.it.orders.map((o) => o.mo), item: p.it.item, lines: typed, names }).catch(() => ({ ok: false as const, error: NO_ANSWER }));
        if (!r.ok) { setMsg({ ok: false, text: `${p.it.product}: ${r.error}${done.length ? ` (saved before it: ${done.join(", ")})` : ""}` }); break; }
        done.push(p.it.product);
        savedItems.push(p.it.item);
      }
      if (done.length) {
        setValues((v) => Object.fromEntries(Object.entries(v).filter(([k]) => !savedItems.some((item) => k.startsWith(`${item}|`)))));
        setAdded((a) => a.flatMap((x) => { const keep = x.items.filter((i) => !savedItems.includes(i)); return keep.length === 0 && x.items.length > 0 ? [] : [{ ...x, items: keep }]; }));
        reload();
        onSaved();
        setMsg((m) => m ?? { ok: true, text: `Saved: ${done.join(" · ")}.` });
      }
    });
  };

  return (
    <>
    <Modal icon={BrickWall} tone="material"
      title={<>Material of <span className="ltr">{label}</span></>}
      sub={view?.bom ? <>BOM <span className="ltr">{view.bom}</span>{view.soi ? <> · <span className="ltr">{view.soi}</span></> : null}</> : undefined}
      onClose={() => guard(onClose)}
      busy={pending}
      width={materials.length > 1 || data?.canEnter ? "max-w-6xl" : "max-w-xl"}
      focusField={false}
    >
      {error ? <p className="text-bad-fg font-bold" role="alert">{error}</p> : !data || !view ? <p className="text-muted" role="status">Reading the material…</p> : (
        <div className="space-y-3">
          {parts.length === 0 ? <p className="text-muted">No component of these MOs has a material part of its own.</p> : (
            <>
              {/* the parts: plan and closed — a click opens one's own window */}
              <div className="mm-parts">
                {parts.map(({ it, lines }) => {
                  const f = partFigures(it);
                  const set = lines.filter((l) => l.set).length;
                  return (
                    <button key={it.item} type="button" className="mm-part" onClick={() => guard(() => onOpen(it.item))} title={`Open ${it.product} — ${formatQty(f.closed)} of ${formatQty(f.plan)} closed; its MOs, figures and closings`}>
                      <span className="font-bold truncate">{it.product}</span>
                      <Meter value={f.plan > 0 ? f.closed / f.plan : 0} size="sm" color={f.open > 0 ? undefined : "var(--ok-fg)"} />
                      <span className="flex items-baseline justify-between gap-2 text-xs tabnum whitespace-nowrap">
                        <span className="text-muted">{formatQty(f.closed)} / {formatQty(f.plan)} closed</span>
                        <span className={`font-semibold ${set > 0 ? "text-foreground" : "text-bad-fg"}`}>{set > 0 ? `${set} set` : "not set"}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
              {materials.length > 0 && (
                <div className="flex flex-wrap items-center gap-2" role="search" aria-label="Filter the materials">
                  <FilterSelect label="Part" value={onlyPart} onChange={setOnlyPart} options={parts.map((p) => ({ value: p.it.item, label: p.it.product }))} />
                  <FilterSelect label="Material" value={onlyCode} onChange={setOnlyCode} options={materials.map((m) => ({ value: m.code, label: m.name ? `${m.code} — ${m.name}` : m.code }))} />
                  {(onlyPart || onlyCode) && <span className="text-xs text-muted tabnum">{shown.length} of {materials.length} materials</span>}
                </div>
              )}
              {materials.length === 0 && <p className="text-sm text-muted">No BOM yet — {data.canEnter ? "add the materials the parts take below, or open a part." : "open a part to see its material."}</p>}
              {(materials.length > 0 || data.canEnter) && (
                <div className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(min(100%,22rem),1fr))]">
                  {shown.length === 0 && materials.length > 0 && <p className="text-sm text-muted col-span-full">No material matches the filter.</p>}
                  {shown.map((m) => {
                    const rows = rowsOf(m.code);
                    // what one unit of each part below takes of it, added up — as it reads now (typed figures included)
                    const perUnit = rows.map((r) => { const t = (data.canEnter ? textOf(r.it.item, m.code, r.l.value) : shownText(r.l.value)).trim(); const n = Number(t); return t !== "" && Number.isFinite(n) ? n : null; });
                    const anyFigure = perUnit.some((n) => n !== null);
                    const total = round3(perUnit.reduce<number>((n, v) => n + (v ?? 0), 0));
                    const uom = m.uom || rows.find((r) => r.l.uom)?.l.uom || "";
                    const addable = parts.filter((p) => (!onlyPart || p.it.item === onlyPart) && !rows.some((r) => r.it.item === p.it.item));
                    const onlyAdded = added.some((a) => a.code === m.code) && rows.every((r) => isAdded(r.it.item, m.code));
                    return (
                      <section key={m.code} className="mm-card" aria-label={m.code}>
                        <header className="mm-card-head">
                          <div className="min-w-0">
                            <h3 className="font-bold leading-tight ltr flex items-center gap-1.5">
                              {m.code}
                              {onlyAdded && <IconTag kind="added" />}
                            </h3>
                            {(m.name || uom) && <p className="text-xs text-muted truncate" title={m.name}>{m.name}{m.name && uom ? " · " : ""}{uom}</p>}
                          </div>
                          <div className="mm-total" title={`The Actual / unit of the parts below added up — what one unit of each takes of ${m.code}`}>
                            <span className="mm-total-label">Total / unit</span>
                            <span className="mm-total-value tabnum">{anyFigure ? formatQty(total) : "—"}{anyFigure && uom ? <span className="mm-total-uom"> {uom}</span> : null}</span>
                          </div>
                          {onlyAdded && <button type="button" className="btn btn-sm btn-ghost -me-1" onClick={() => dropMaterial(m.code)} disabled={pending} aria-label={`Take ${m.code} out`} title="Take this material out — nothing is saved for it yet"><X size={14} aria-hidden /></button>}
                        </header>
                        {rows.length > 0 ? (
                          <TableFrame density="own" enlarge={false}>
                          <table className="mm-table">
                            <thead>
                              <tr>
                                <th scope="col" className="text-left">Part</th>
                                <th scope="col" className="text-right" title="What one unit takes, as the BOM says">BOM/unit</th>
                                <th scope="col" className="text-right" title={`What one unit takes now, on every MO of the part here. ${KEEP_NOTE}`}>Actual/unit</th>
                              </tr>
                            </thead>
                            <tbody>
                              {rows.map(({ it, l }) => {
                                const k = `${it.item}|${m.code}`;
                                const fresh = isAdded(it.item, m.code) && !l.set;
                                const mixedTitle = l.mixed ? `Its MOs differ: ${perMoWords(it.orders, l.values)} — a figure typed here goes on all of them` : undefined;
                                return (
                                  <tr key={it.item}>
                                    <td className="pe-2">
                                      <button type="button" className="font-semibold text-brand-ink hover:underline text-left" onClick={() => guard(() => onOpen(it.item))} title={`Open ${it.product}`}>{it.product}</button>
                                      {!l.onBom && !fresh && <IconTag kind="offBom" className="ms-1" />}
                                    </td>
                                    <td className="text-right tabnum">{l.onBom ? formatQty(l.perUnit) : <span className="text-muted">—</span>}</td>
                                    <td className="text-right">
                                      {data.canEnter ? (
                                        <span className="inline-flex items-center gap-1">
                                          <input
                                            type="text" inputMode="decimal"
                                            className={`ctl w-20 text-right tabnum ${values[k] !== undefined ? "font-bold" : ""}`}
                                            value={textOf(it.item, m.code, l.value)} placeholder={l.mixed ? "mixed" : "—"}
                                            onChange={(e) => { setMsg(null); setValues((v) => ({ ...v, [k]: e.target.value })); }}
                                            disabled={pending}
                                            aria-label={`${m.code} actual per unit of ${it.product}`}
                                            title={mixedTitle}
                                          />
                                          {fresh && <button type="button" className="btn btn-sm btn-ghost px-1" onClick={() => dropPart(m.code, it.item)} disabled={pending} aria-label={`Take ${it.product} off ${m.code}`} title="Take this part off — nothing is saved for it yet"><X size={14} aria-hidden /></button>}
                                        </span>
                                      ) : <span className="tabnum font-semibold" title={mixedTitle}>{l.mixed ? "mixed" : l.value === null ? <span className="text-muted">—</span> : formatQty(l.value)}</span>}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                          </TableFrame>
                        ) : <p className="text-sm text-muted">Add the parts made from it, with what one unit takes.</p>}
                        {data.canEnter && addable.length > 0 && (
                          <Select
                            compact
                            className="w-full mt-auto"
                            value=""
                            onChange={(e) => addPart(m.code, m.name, e.target.value)}
                            disabled={pending}
                            aria-label={`Add a part made from ${m.code}`}
                          >
                            <option value="">+ Add a part made from it…</option>
                            {addable.map((p) => <option key={p.it.item} value={p.it.item}>{p.it.product}</option>)}
                          </Select>
                        )}
                      </section>
                    );
                  })}
                  {data.canEnter && (
                    <form className="mm-card mm-card-add" onSubmit={(e) => { e.preventDefault(); addMaterial(); }} aria-label="Add a material">
                      <h3 className="font-bold leading-tight">+ Add a material</h3>
                      <p className="text-xs text-muted">One not on the BOM — a substitute, or another sheet the parts are cut from. Then add the parts made from it.</p>
                      <div className="flex gap-2 mt-auto">
                        <input type="text" className="ctl flex-1 min-w-0" list="mm-summary-codes" placeholder="Material code, e.g. C-SHR-012" value={newCode} onFocus={loadCodes} onChange={(e) => setNewCode(e.target.value)} disabled={pending} aria-label="Code of the material to add" />
                        <datalist id="mm-summary-codes">{(codes ?? []).map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</datalist>
                        <button type="submit" className="btn btn-sm btn-secondary" disabled={pending || !newCode.trim()}>Add</button>
                      </div>
                    </form>
                  )}
                </div>
              )}
            </>
          )}
          {msg && <p role="status" className={`text-sm font-bold ${msg.ok ? "text-ok-fg" : "text-bad-fg"}`}>{msg.text}</p>}
          {data.canEnter && parts.length > 0 && (
            <div className="flex flex-wrap items-center justify-end gap-3">
              <p className="text-xs text-muted me-auto">{KEEP_NOTE}{mos.length > 1 ? " A figure saved here goes on every MO of the part." : ""} Empty a figure to clear it.</p>
              <button type="button" className="btn btn-sm btn-primary" onClick={save} disabled={pending || changes.length === 0}>{pending ? "Saving…" : changes.length > 1 ? `Save ${changes.length} parts` : "Save"}</button>
            </div>
          )}
          {!data.canEnter && <p className="text-xs text-muted">Setting the material needs “Material — actual”.</p>}
        </div>
      )}
    </Modal>
    {leaveDialog}
    </>
  );
}

/** The window on its own, to read only — opened from the Material tab, the trace or the 3D model, its
 *  alerts or the Material tab: the figures per unit and what was closed,
 *  never a place to set them (that is the Plan Tracker's 🧱). */
export function MoMaterialWindow(props: { mos: string[]; items: string[]; label: string; onClose: () => void }) {
  return <MaterialDialog {...props} viewOnly />;
}

function MaterialDialog({ mos, items, label, start = "", viewOnly = false, onClose, onBack, onSaved }: {
  mos: string[]; items: string[]; label: string; start?: string; onClose: () => void; onSaved?: () => void;
  /** Only the figures and the closings — nothing to type, no Save. */
  viewOnly?: boolean;
  /** Back to the materials popup it was opened from. */
  onBack?: () => void;
}) {
  const { data, error, reload } = useMaterial(mos, items);
  const [tab, setTab] = useState(start);
  const [busy, setBusy] = useState(false);
  // the open part's figures typed and not saved (ItemPanel says so): Close, Back and another part's tab ask first (UI2-2)
  const [dirty, setDirty] = useState(false);
  const { guard, dialog: leaveDialog } = useLeaveGuard(dirty && "The material figures typed here");
  // opens on the first component with a BOM, else the first
  const current = data?.view.items.find((i) => i.item === tab) ?? data?.view.items.find((i) => (i.bom?.lines.length ?? 0) > 0) ?? data?.view.items[0];
  return (
    <>
    <Modal icon={BrickWall} tone="material" title={<>Material for <span className="ltr">{label}</span></>} sub={data?.view.bom ? <>BOM <span className="ltr">{data.view.bom}</span>{data.view.soi ? <> · <span className="ltr">{data.view.soi}</span></> : null}</> : undefined} onClose={() => guard(onClose)} busy={busy} width="max-w-5xl" focusField={false}>
      {error ? <p className="text-bad-fg font-bold" role="alert">{error}</p> : !data ? <p className="text-muted" role="status">Reading the material…</p> : (
        <div className="space-y-3">
          {onBack && <button type="button" className="btn btn-sm btn-ghost" onClick={() => guard(onBack)} disabled={busy}>← Back to the materials</button>}
          {data.view.unknown.length > 0 && <p className="text-xs text-warn-fg font-bold">Not a transformer order on the Plan Tracker: <span className="ltr">{data.view.unknown.join(", ")}</span></p>}
          {data.view.items.length > 1 && <Tabs label="Component" value={current?.item ?? ""} onChange={(t) => guard(() => setTab(t))} items={data.view.items.map((i) => ({ id: i.item, label: i.product }))} />}
          {current ? <ItemPanel key={current.item} it={current} canEnter={data.canEnter && !viewOnly} viewOnly={viewOnly} onChanged={() => { reload(); onSaved?.(); }} setBusy={setBusy} setDirty={setDirty} /> : <p className="text-muted">No component of these MOs has a material part of its own.</p>}
        </div>
      )}
    </Modal>
    {leaveDialog}
    </>
  );
}

function ItemPanel({ it, canEnter, viewOnly, onChanged, setBusy, setDirty }: { it: Part; canEnter: boolean; viewOnly: boolean; onChanged: () => void; setBusy: (b: boolean) => void; setDirty: (d: boolean) => void }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const group = it.orders.length > 1;
  const f = partFigures(it);
  // a BOM's figures go on the MOs ticked (all of them, to start)
  const [picked, setPicked] = useState<Set<string>>(() => new Set(it.orders.map((o) => o.mo)));
  const chosen = group ? it.orders.filter((o) => picked.has(o.mo)) : it.orders;

  // the BOM's lines, then the materials set before that are not on it, then the ones added now
  const [extras, setExtras] = useState<{ code: string; name: string }[]>([]);
  const bomLines = it.bom?.lines ?? [];
  const lines = specLinesOf({ bomLines, orders: chosen }, extras);
  const [codes, setCodes] = useState<{ code: string; name: string }[] | null>(null);
  const [newCode, setNewCode] = useState("");
  const loadCodes = () => { if (codes === null) { setCodes([]); materialCodesAction().then((r) => r.ok && setCodes(r.data)).catch(() => undefined); } };
  const addCode = () => {
    const code = newCode.trim().toUpperCase();
    const bad = extraCodeError(code);
    if (bad) { setMsg({ ok: false, text: bad }); return; }
    if (lines.some((l) => l.code === code)) { setMsg({ ok: false, text: `${code} is already in the list.` }); return; }
    setExtras((x) => [...x, { code, name: codes?.find((c) => c.code === code)?.name ?? "" }]);
    setNewCode("");
    setMsg(null);
  };

  const [values, setValues] = useState<Record<string, string>>({});
  const bomCodes = bomLines.map((l) => l.code);
  const rows = lines.map((l) => {
    const typed = values[l.code];
    const text = typed ?? shownText(l.value);
    const edited = typed !== undefined && (l.mixed ? typed.trim() !== "" : typed.trim() !== shownText(l.value));
    return { ...l, text, edited, blank: bomCodes.includes(l.code) && !l.set };
  });
  const edits = rows.filter((l) => l.edited);
  const dirty = edits.length > 0 || extras.length > 0;
  useEffect(() => { setDirty(dirty); }, [dirty, setDirty]);
  useEffect(() => () => setDirty(false), [setDirty]); // another part's tab: nothing of this one is held any more
  const blank = rows.filter((l) => l.blank).map((l) => l.code);

  const save = () => {
    if (chosen.length === 0) { setMsg({ ok: false, text: "Tick the MOs the figures go on." }); return; }
    const typed: EntryLineIn[] = [];
    for (const l of edits) {
      const v = typedValue(l.text);
      if (v === undefined) { setMsg({ ok: false, text: `${l.code} is not a number.` }); return; }
      typed.push({ code: l.code, value: v });
    }
    const err = specError(typed);
    if (err) { setMsg({ ok: false, text: err }); return; }
    setMsg(null);
    setBusy(true);
    start(async () => {
      const names = Object.fromEntries(edits.filter((l) => !l.onBom && l.name).map((l) => [l.code, l.name]));
      const r = await setMoMaterialAction({ mos: chosen.map((o) => o.mo), item: it.item, lines: typed, names }).catch(() => ({ ok: false as const, error: NO_ANSWER }));
      setBusy(false);
      if (r.ok) {
        setValues({});
        setExtras([]);
        setMsg({ ok: true, text: r.data.changed === 0 ? "Nothing changed." : group ? `Saved on ${r.data.mos.length} MO${r.data.mos.length === 1 ? "" : "s"}.` : "Saved." });
        onChanged();
      } else setMsg({ ok: false, text: r.error });
    });
  };

  const closings = it.orders.flatMap((o) => o.closings).sort((a, b) => b.atISO.localeCompare(a.atISO));

  return (
    <div className="space-y-3">
      <div className="kpi-strip kpi-strip-tight">
        <div className="kpi"><div className="kpi-label">Monthly plan</div><div className="kpi-value">{formatQty(f.plan)}</div></div>
        <div className="kpi" title="The units cut of the part to date — the Plan Tracker's Fab column (the papers read)">
          <div className="kpi-label">Cut</div>
          <div className="kpi-value">{formatQty(f.cut)}</div>
        </div>
        <div className="kpi" title="The quantity closed, each kept with the material it was closed with">
          <div className="kpi-label">Closed</div>
          <div className={`kpi-value ${f.closed > f.plan + 1e-9 ? "text-warn-fg" : ""}`}>{formatQty(f.closed)}</div>
        </div>
        <div className="kpi" title="What the plan still has to close — it takes the figures below">
          <div className="kpi-label">Open</div>
          <div className={`kpi-value ${f.open > 0 ? "" : "text-ok-fg"}`}>{formatQty(f.open)}</div>
        </div>
      </div>
      {!it.bom && <p className="text-sm text-muted">No BOM kept for this part.</p>}

      {group && (
        <TableFrame>
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="text-left">
                {canEnter && <Th label="" className="w-8" hint="The MOs a figure saved below goes on" />}
                <Th label="MO" hint="In the plan's order" />
                <Th label="Plan" num className="text-right" full="Monthly plan" hint="What the monthly plan asks this MO to make of the component (less what is outsourced)" />
                <Th label="Cut" num className="text-right" full="Cut" hint="The units cut of the component to date — the Plan Tracker's Fab column (the papers read)" />
                <Th label="Closed" num className="text-right" full="Closed" hint="The quantity closed on this MO, kept with its material" />
                <Th label="Set" num className="text-right" full="Materials set" hint="How many materials have a figure per unit on this MO" />
              </tr>
            </thead>
            <tbody>
              {it.orders.map((o) => (
                <tr key={o.mo} className={`border-t ${canEnter && !picked.has(o.mo) ? "opacity-60" : ""}`}>
                  {canEnter && (
                    <td className="px-2 py-1">
                      <input type="checkbox" checked={picked.has(o.mo)} disabled={pending} onChange={(e) => setPicked((p) => { const n = new Set(p); if (e.target.checked) n.add(o.mo); else n.delete(o.mo); return n; })} aria-label={`Set the figures on ${o.mo}`} />
                    </td>
                  )}
                  <td className="px-2 py-1 ltr whitespace-nowrap font-semibold">{o.mo}</td>
                  <td className="px-2 py-1 text-right tabnum">{formatQty(o.planned)}</td>
                  <td className="px-2 py-1 text-right tabnum">{formatQty(o.cut)}</td>
                  <td className="px-2 py-1 text-right tabnum">{formatQty(o.closedQty)}</td>
                  <td className="px-2 py-1 text-right tabnum">{o.spec.length || <span className="text-bad-fg font-semibold">none</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableFrame>
      )}

      {(lines.length > 0 || canEnter) && (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); if (canEnter) save(); }} aria-label={canEnter ? `Set the ${it.product} material` : `The ${it.product} material`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="mm-section">Material <span className="tabnum">· {lines.length}</span></h3>
            {canEnter && <p className="text-xs text-muted">{KEEP_NOTE}</p>}
          </div>
          <TableFrame>
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="text-left">
                  <Th label="Material" hint="The material's code, its name and unit" />
                  <Th label="BOM/unit" num className="text-right" hint="What one unit takes, as the BOM says" />
                  <Th label="For plan" num className="text-right" hint="BOM/unit × the monthly plan" />
                  <Th label="Actual/unit" num className="text-right" hint={group ? "What one unit takes now — the figure the ticked MOs share; mixed when they differ" : "What one unit takes now"} />
                  <Th label="vs BOM" num className="text-right" hint="The actual per unit against the BOM's — red over, amber under" />
                </tr>
              </thead>
              <tbody>
                {rows.map((l) => {
                  const n = typedValue(l.text);
                  const actual = typeof n === "number" ? n : null;
                  const vs = actual === null || !l.onBom ? null : versusBom(actual, l.perUnit, 1);
                  const mixedTitle = l.mixed ? `The MOs differ: ${perMoWords(chosen, l.values)}` : undefined;
                  return (
                    <tr key={l.code} className="border-t hover:bg-surface-2">
                      <td className="px-2 py-1.5 min-w-[12rem]">
                        <span className="ltr font-bold whitespace-nowrap">{l.code}</span>
                        {!l.onBom && <IconTag kind="offBom" className="ms-2" />}
                        {l.blank && <IconTag kind="notSet" className="ms-2" title={<>Not set — no figure for it, not even 0: the <BrickWall size={13} className="inline -mt-0.5" role="img" aria-label="brick" /> stays yellow</>} />}
                        {(l.name || l.uom) && <span className="block text-xs text-muted">{l.name}{l.uom ? ` · ${l.uom}` : ""}</span>}
                      </td>
                      <td className="px-2 py-1.5 text-right tabnum">{l.onBom ? formatQty(l.perUnit) : "—"}</td>
                      <td className="px-2 py-1.5 text-right tabnum">{l.onBom ? formatQty(l.perUnit * f.plan) : "—"}</td>
                      <td className="px-2 py-1.5 text-right">
                        {canEnter ? (
                          <input type="text" className={`ctl w-24 text-right tabnum ${l.edited ? "font-bold" : ""}`} inputMode="decimal" value={l.text} placeholder={l.mixed ? "mixed" : "—"} onChange={(e) => { setMsg(null); setValues((v) => ({ ...v, [l.code]: e.target.value })); }} disabled={pending} aria-label={`${l.code} actual per unit`} title={mixedTitle} />
                        ) : <span className="tabnum" title={mixedTitle}>{l.mixed ? "mixed" : l.value === null ? <span className="text-muted">—</span> : formatQty(l.value)}</span>}
                      </td>
                      <td className="px-2 py-1.5 text-right tabnum">{vs === null ? <span className="text-muted">—</span> : <span className={`pill ${pctPill(vs)}`}>{pct(vs)}</span>}</td>
                    </tr>
                  );
                })}
                {lines.length === 0 && (
                  <tr><td colSpan={5} className="px-2 py-2 text-muted">No BOM for this part yet — add the materials it takes below.</td></tr>
                )}
              </tbody>
            </table>
          </TableFrame>
          {canEnter && (
            <div className="flex flex-wrap items-center gap-2">
              <input type="text" className="ctl w-52" list={`mm-codes-${it.item}`} placeholder="Add a material — its code" title="A substitute or a material not on the BOM" value={newCode} onFocus={loadCodes} onChange={(e) => setNewCode(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); addCode(); } }} disabled={pending} aria-label="Code of a material not on the BOM" />
              <datalist id={`mm-codes-${it.item}`}>{(codes ?? []).map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</datalist>
              <button type="button" className="btn btn-sm btn-secondary" onClick={addCode} disabled={pending || !newCode.trim()}>+ Add</button>
              <span className="text-xs text-muted me-auto">Empty a figure to clear it; 0 means none is used.</span>
              <button type="submit" className="btn btn-sm btn-primary" disabled={pending || edits.length === 0}>{pending ? "Saving…" : group ? `Save on ${chosen.length} MO${chosen.length === 1 ? "" : "s"}` : "Save"}</button>
            </div>
          )}
          {blank.length > 0 && (
            <p className="text-sm text-warn-fg font-bold" role="note">
              No figure for <span className="ltr">{blank.join(", ")}</span>.
              {viewOnly ? <>{" "}Set {blank.length === 1 ? "it" : "them"} on the Plan Tracker&apos;s <BrickWall size={13} className="inline -mt-0.5" role="img" aria-label="brick" /> — 0 if none is used.</> : ` Type ${blank.length === 1 ? "it" : "them"} — 0 if none is used.`}
            </p>
          )}
        </form>
      )}
      {!canEnter && !viewOnly && <p className="text-xs text-muted">Setting the material needs “Material — actual”.</p>}
      {msg && <p role="status" className={`text-sm font-bold ${msg.ok ? "text-ok-fg" : "text-bad-fg"}`}>{msg.text}</p>}

      {closings.length > 0 && <ClosingsList closings={closings} group={group} />}
    </div>
  );
}

/** The quantities closed, each with the material it was closed with — kept as they were. */
function ClosingsList({ closings, group }: { closings: MoMaterialEntryView[]; group: boolean }) {
  return (
    <section className="space-y-1.5" aria-label="Closed">
      <h3 className="mm-section">Closed <span className="tabnum">· {closings.length}</span></h3>
      <TableFrame>
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="text-left">
              <Th label="When" />
              <Th label="Closed MO" />
              {group && <Th label="MO" />}
              <Th label="Units" num className="text-right" />
              <Th label="Closed with" hint="What each material took for those units (hover a row for where it came from); it stays as it was whatever the figures become later" />
            </tr>
          </thead>
          <tbody>
            {closings.map((e) => (
              <tr key={e.id} className="border-t">
                <td className="px-2 py-1 whitespace-nowrap">{formatDateTime(e.atISO)}</td>
                <td className="px-2 py-1 ltr whitespace-nowrap">{e.closedMo ?? "—"}</td>
                {group && <td className="px-2 py-1 ltr whitespace-nowrap">{e.mo}</td>}
                <td className="px-2 py-1 text-right tabnum">{formatQty(e.units)}</td>
                <td className="px-2 py-1 text-xs min-w-[18rem]" title={e.note || undefined}>
                  <span className="flex flex-wrap gap-1">{e.lines.map((l) => <span key={l.code} className="pill pill-muted whitespace-nowrap"><span className="ltr font-semibold text-foreground">{l.code}</span> <span className="tabnum">{formatQty(l.actual)}</span></span>)}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableFrame>
    </section>
  );
}
