"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Trash2 } from "lucide-react";
import { saveDeskLine, removeDeskLine } from "@/app/handover/deskActions";
import { ShiftPicker, useShift } from "@/components/ShiftPicker";
import { ATTENDANCE_LABEL } from "@/lib/domain/shifts";
import { SAVE_UNCONFIRMED } from "@/components/ui";
import {
  DESK_PRODUCTS, DESK_STAGES, DESK_UNITS, STAGE_LABEL, UNIT_LABEL, spreadText, stageApplies,
  type DeskProduct, type DeskStage, type DeskUnit,
} from "@/lib/domain/productionDesk";
import type { DeskDay, DeskLineRow } from "@/lib/server/productionDesk";

// The production desk (Daily log → Record): the day and the shift on top,
// one form for a line — department, machine, product, BOM, part, quantity,
// hours — and the day's lines below by shift and department, each with where
// the app put it. The form keeps the department, machine, product and BOM
// after a save, so a machine's parts go in one after the other.

/** The Plant setup department a desk stage's machines are under. */
const MACHINE_DEPT: Record<DeskStage, string[]> = {
  Cut: ["Cut"], Bend: ["Cut"], Weld: ["Welding"], ShotBlast: ["ShotBlast"], Paint: ["Painting"],
};

type Draft = {
  stage: DeskStage; machine: string; product: DeskProduct; bom: string; part: string; qty: string; unit: DeskUnit;
  mo: string; runH: string; downH: string; downReason: string; note: string;
};
const EMPTY: Draft = { stage: "Cut", machine: "", product: "TX", bom: "", part: "", qty: "", unit: "unit", mo: "", runH: "", downH: "", downReason: "", note: "" };

export function ProductionDesk({ data, todayISO }: { data: DeskDay; todayISO: string }) {
  const router = useRouter();
  const shift = useShift();
  const [d, setD] = useState<Draft>(EMPTY);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, startSave] = useTransition();
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const qtyRef = useRef<HTMLInputElement>(null);

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => { setMsg(null); setD((x) => ({ ...x, [k]: v })); };
  const bomInfo = useMemo(() => new Map(data.boms.map((b) => [b.bom, b])), [data.boms]);
  const boms = data.boms.filter((b) => b.product === d.product);
  const machines = data.machines.filter((m) => MACHINE_DEPT[d.stage].includes(m.dept));
  const mos = bomInfo.get(d.bom.trim().toUpperCase())?.mos ?? [];

  function pickBom(v: string) {
    const b = bomInfo.get(v.trim().toUpperCase());
    setMsg(null);
    setD((x) => ({ ...x, bom: v, product: b ? b.product : x.product, mo: "" }));
  }

  // a part's quantity is pieces, whole units have no part — sheets stay as picked
  function pickPart(v: string) {
    setMsg(null);
    setD((x) => ({ ...x, part: v, unit: !v.trim() ? "unit" : x.unit === "unit" ? "pcs" : x.unit }));
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!shift) { setMsg({ ok: false, text: "Pick the shift first — Day or Night." }); return; }
    const fd = new FormData();
    fd.set("date", data.dateISO);
    fd.set("shift", shift);
    for (const [k, v] of Object.entries(d)) fd.set(k, v);
    startSave(async () => {
      // a save that did not answer may still have landed: say so, never resend blind
      const res = await saveDeskLine(fd).catch(() => null);
      if (!res) { setMsg({ ok: false, text: SAVE_UNCONFIRMED }); router.refresh(); return; }
      if (!res.ok) { setMsg({ ok: false, text: res.error }); return; }
      setMsg({ ok: true, text: `Saved: ${res.text}` });
      setD((x) => ({ ...x, part: "", qty: "", mo: "", runH: "", downH: "", downReason: "", note: "" }));
      qtyRef.current?.focus();
      router.refresh();
    });
  }

  function remove(id: number) {
    if (confirmId !== id) { setConfirmId(id); return; }
    setConfirmId(null);
    const fd = new FormData();
    fd.set("id", String(id));
    startSave(async () => {
      const res = await removeDeskLine(fd).catch(() => ({ ok: false as const, error: SAVE_UNCONFIRMED }));
      setMsg(res.ok ? { ok: true, text: "Line deleted — its quantities came off the orders." } : { ok: false, text: res.error });
      if (res.ok) router.refresh();
    });
  }

  const field = "flex flex-col gap-1 text-xs font-semibold";
  const shifts = (["S9", "S11"] as const).map((s) => ({ s, lines: data.lines.filter((l) => l.shift === s) })).sort((a, b) => (a.s === shift ? -1 : b.s === shift ? 1 : 0));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-surface-2 p-3">
        <label className={field}>
          Day
          <input type="date" className="ctl" value={data.dateISO} max={todayISO}
            onChange={(e) => e.target.value && router.push(`/handover/desk?day=${e.target.value}`)} />
        </label>
        <div className={field}>
          Shift
          <ShiftPicker />
        </div>
      </div>

      <form onSubmit={save} className="space-y-3 rounded-lg border p-3">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <label className={field}>
            Department
            <select className="ctl" value={d.stage} onChange={(e) => { const s = e.target.value as DeskStage; set("stage", s); if (!stageApplies(s, d.product)) set("product", "TX"); }}>
              {DESK_STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
            </select>
          </label>
          <label className={field}>
            Machine
            <input className="ctl" list="desk-machines" value={d.machine} placeholder="BOD1, B-3…" onChange={(e) => set("machine", e.target.value)} />
            <datalist id="desk-machines">{machines.map((m) => <option key={m.label} value={m.label} />)}</datalist>
          </label>
          <label className={field}>
            Product
            <select className="ctl" value={d.product} onChange={(e) => set("product", e.target.value as DeskProduct)}>
              {DESK_PRODUCTS.filter((p) => stageApplies(d.stage, p)).map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </label>
          <label className={`${field} col-span-2 sm:col-span-1`}>
            BOM
            <input className="ctl" list="desk-boms" value={d.bom} required placeholder="FG code" onChange={(e) => pickBom(e.target.value)} />
            <datalist id="desk-boms">{boms.map((b) => <option key={b.bom} value={b.bom}>{`${b.mos.length} open`}</option>)}</datalist>
          </label>
          <label className={`${field} col-span-2 sm:col-span-1`}>
            Part <span className="font-normal text-muted">(empty = whole units)</span>
            <input className="ctl" value={d.part} placeholder="022 tank side wall" onChange={(e) => pickPart(e.target.value)} />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className={field}>
              Qty
              <input ref={qtyRef} className="ctl tabnum" type="number" inputMode="numeric" min={1} step={1} required value={d.qty} onChange={(e) => set("qty", e.target.value)} />
            </label>
            <label className={field}>
              Unit
              <select className="ctl" value={d.unit} onChange={(e) => set("unit", e.target.value as DeskUnit)}>
                {DESK_UNITS.map((u) => <option key={u} value={u}>{UNIT_LABEL[u]}</option>)}
              </select>
            </label>
          </div>
          <label className={field}>
            MO <span className="font-normal text-muted">(optional)</span>
            <input className="ctl" list="desk-mos" value={d.mo} placeholder="the app picks" onChange={(e) => set("mo", e.target.value)} />
            <datalist id="desk-mos">{mos.map((m) => <option key={m} value={m} />)}</datalist>
          </label>
          <label className={field}>
            Run h
            <input className="ctl tabnum" type="number" inputMode="decimal" min={0} max={24} step={0.25} value={d.runH} onChange={(e) => set("runH", e.target.value)} />
          </label>
          <label className={field}>
            Breakdown h
            <input className="ctl tabnum" type="number" inputMode="decimal" min={0} max={24} step={0.25} value={d.downH} onChange={(e) => set("downH", e.target.value)} />
          </label>
          <label className={`${field} col-span-2 sm:col-span-1`}>
            Breakdown reason
            <input className="ctl" value={d.downReason} required={Number(d.downH) > 0} onChange={(e) => set("downReason", e.target.value)} />
          </label>
          <label className={`${field} col-span-2`}>
            Notes
            <input className="ctl" value={d.note} onChange={(e) => set("note", e.target.value)} />
          </label>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-3">
          <span role="status" className={`text-sm ${msg ? (msg.ok ? "font-semibold text-ok-fg" : "font-semibold text-bad-fg") : "text-muted"}`}>
            {msg ? msg.text : "The app puts it on the BOM's open orders: this week's plan first, then the oldest due. What has no open order is ahead."}
          </span>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving && <Loader2 size={14} className="animate-spin" aria-hidden />} Save line
          </button>
        </div>
      </form>

      {shifts.map(({ s, lines }) => (
        <section key={s} className="overflow-x-auto rounded-lg border">
          <h2 className="bg-surface-2 px-3 py-2 text-sm font-bold">{ATTENDANCE_LABEL[s === "S9" ? "day" : "night"]} shift · {lines.length} line{lines.length === 1 ? "" : "s"}</h2>
          {lines.length === 0 ? <p className="p-3 text-sm text-muted">Nothing recorded on this shift yet.</p> : (
            <table className="w-full min-w-[760px] border-collapse text-sm">
              <thead className="bg-brand-fill text-xs text-white">
                <tr>
                  <th className="p-2 text-left">Department</th><th className="p-2 text-left">Machine</th><th className="p-2 text-left">BOM</th>
                  <th className="p-2 text-left">Part</th><th className="p-2 text-right">Qty</th><th className="p-2 text-left">Went to</th>
                  <th className="p-2 text-right">Run h</th><th className="p-2 text-left">Breakdown</th><th className="p-2" />
                </tr>
              </thead>
              <tbody>
                {DESK_STAGES.flatMap((st) => lines.filter((l) => l.stage === st)).map((l) => <Row key={l.id} l={l} confirm={confirmId === l.id} busy={saving} onDelete={() => remove(l.id)} />)}
              </tbody>
            </table>
          )}
        </section>
      ))}
    </div>
  );
}

function Row({ l, confirm, busy, onDelete }: { l: DeskLineRow; confirm: boolean; busy: boolean; onDelete: () => void }) {
  return (
    <tr className="border-t align-top">
      <td className="p-2 font-semibold">{STAGE_LABEL[l.stage as DeskStage] ?? l.stage}</td>
      <td className="p-2">{l.machine || "—"}</td>
      <td className="p-2"><span className="font-semibold">{l.bom}</span> <span className="text-xs text-muted">{l.product}</span></td>
      <td className="p-2">{l.part ?? <span className="text-muted">whole units</span>}</td>
      <td className="p-2 text-right font-semibold tabnum">{l.qty} <span className="text-xs font-normal text-muted">{UNIT_LABEL[l.unit as DeskUnit] ?? l.unit}</span></td>
      <td className="p-2 text-xs">
        {spreadText(l)}
        {l.ahead > 0 && <span className="block text-warn-fg">{l.ahead} found no open order</span>}
        {l.note && <span className="block text-muted">{l.note}</span>}
      </td>
      <td className="p-2 text-right tabnum">{l.runH ?? "—"}</td>
      <td className="p-2 text-xs">{l.downH ? `${l.downH} h · ${l.downReason ?? ""}` : "—"}</td>
      <td className="p-2 text-right">
        <button type="button" className={`btn btn-sm ${confirm ? "btn-danger" : "btn-ghost"}`} disabled={busy} onClick={onDelete} aria-label={`Delete the line ${l.bom} ${l.part ?? ""}`}>
          <Trash2 size={14} aria-hidden /> {confirm ? "Delete?" : ""}
        </button>
      </td>
    </tr>
  );
}
