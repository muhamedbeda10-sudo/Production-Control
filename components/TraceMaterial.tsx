"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { BrickWall, ExternalLink } from "lucide-react";
import { materialSummary, type MaterialLineView } from "@/lib/domain/material";
import { FIELD_DP, formatNumber } from "@/lib/domain/format";
import { MATERIAL_LINE, hrefWithLine } from "@/lib/domain/lines";
import { sameOrderAs } from "@/lib/domain/materialParent";
import type { UserPrefs } from "@/lib/domain/userPrefs";
import { MO_MATERIAL_ITEMS, partMaterialRows } from "@/lib/domain/moMaterial";
import type { MoMaterialView } from "@/lib/server/moMaterial";
import { MaterialLinesTable } from "@/components/MaterialClient";
import { TableEmpty, TableFrame } from "@/components/DataTable";
import { MoMaterialWindow } from "@/components/MoMaterialPopup";
import { varianceText, varianceTone } from "@/components/MaterialLogClient";

// A transformer order's (or code's) MATERIAL on its trace. First the figures
// per order (lib/domain/moMaterial.ts): each part's materials with the BOM's
// quantity for a unit, the figure set now and what the closed units took. Under it, when the earlier nesting sheet carries the order, its lines:
// the nesting sheet's lines
// that belong to it (lib/domain/material.ts traceMaterialMatch), what they
// add up to, and the way to the MATERIAL tab already narrowed to it.

export function TraceMaterial({ lines, prefs, search, code, mos }: {
  lines: MaterialLineView[];
  prefs?: UserPrefs;
  /** What the MATERIAL tab is searched for when opened from here: the order's MO, its SOI or its code. */
  search: string;
  /** The order's code (BOM) and MOs: a line on neither is here through its SOI alone. */
  code: string;
  mos: readonly string[];
}) {
  const router = useRouter();
  // the sheet is no longer uploaded: an order it never carried has no section
  if (lines.length === 0) return null;
  // the tab's entries, searched for the order (?q=)
  const open = () => router.push(hrefWithLine(`/material?q=${encodeURIComponent(search)}`, MATERIAL_LINE));
  const s = materialSummary(lines);
  // filed under the SOI on a code no order of it carries (a sub-assembly, an
  // older revision) — the same lines show on each of the SOI's orders
  const key = (v: string) => v.trim().toUpperCase();
  const own = new Set(mos.map(key));
  // tied to this order — the Parent MO the part was made under
  const ofOrder = sameOrderAs(mos);
  let linked = 0, viaSoi = 0;
  for (const l of lines) {
    if (l.orderMos.some(ofOrder)) linked += 1;
    else if (key(l.bom) !== key(code) && !own.has(key(l.mo))) viaSoi += 1;
  }
  return (
    <section id="nesting" className="rounded-xl bg-surface border overflow-hidden scroll-mt-28">
      <div className="px-3 py-2 border-b border-border/40 flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <h2 className="text-sm font-extrabold uppercase tracking-wide">Nesting sheet</h2>
        {lines.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="pill pill-muted tabnum">{s.lines} line{s.lines === 1 ? "" : "s"}</span>
            <span className="pill pill-muted tabnum ltr">BOM {formatNumber(s.forJob, FIELD_DP.sheets)}</span>
            {s.sheetsUsed !== null && <span className="pill pill-muted tabnum ltr" title="Planned on the nesting sheet — not used yet">nested {formatNumber(s.sheetsUsed, FIELD_DP.sheets)}</span>}
            {s.actualWeightKg !== null && <span className="pill pill-muted tabnum ltr">{formatNumber(s.actualWeightKg, 0)} kg</span>}
            <span className={`pill tabnum ${s.overLines ? "pill-bad" : "pill-ok"}`}>{s.overLines ? `${s.overLines} over the BOM` : "within the BOM"}</span>
          </div>
        )}
        {linked > 0 && (
          <span className="pill pill-ok tabnum text-xs" title="Lines tied to this order exactly — their own MO, or their Parent MO">
            {linked} linked
          </span>
        )}
        {viaSoi > 0 && (
          <span className="pill pill-warn tabnum text-xs" title="Lines the sheet files under the order's SOI on another code (a sub-assembly, an older revision of the code) — they show on each order of the SOI">
            {viaSoi} via the SOI
          </span>
        )}
        <button type="button" onClick={open} className="btn btn-ghost btn-sm ms-auto" title={`Open the MATERIAL tab searched for ${search}`}>
          <ExternalLink size={13} aria-hidden />Open in Material
        </button>
      </div>
      <MaterialLinesTable lines={lines} prefs={prefs} />
    </section>
  );
}

/** The order's material by the figures per order: one row a part and code. */
export function TraceMoMaterial({ view, mos, label }: {
  view: MoMaterialView;
  /** The orders traced — what the 🧱 window opens on. */
  mos: string[];
  label: string;
}) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const parts = view.items.map((it) => ({ it, rows: partMaterialRows(it) })).filter((p) => p.rows.length > 0);
  const closed = (it: MoMaterialView["items"][number]) => it.orders.reduce((n, o) => n + o.closedQty, 0);
  const planned = (it: MoMaterialView["items"][number]) => it.orders.reduce((n, o) => n + o.planned, 0);
  return (
    <section id="material" className="rounded-xl bg-surface border overflow-hidden scroll-mt-28">
      <div className="px-3 py-2 border-b border-border/40 flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <h2 className="text-sm font-extrabold uppercase tracking-wide">Material</h2>
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {parts.map(({ it, rows }) => {
            const blank = rows.filter((r) => r.bomPerUnit !== null && r.perUnit === null).length;
            return (
              <span key={it.item} className={`pill tabnum ${blank === 0 ? "pill-ok" : blank === rows.length ? "pill-bad" : "pill-warn"}`} title={`${it.product}: ${blank === 0 ? "every material of the BOM has a figure set" : `${blank} of ${rows.length} materials with no one figure set`} · ${formatNumber(closed(it), 0)} of ${formatNumber(planned(it), 0)} closed`}>
                {it.item} {formatNumber(closed(it), 0)}/{formatNumber(planned(it), 0)}
              </span>
            );
          })}
        </div>
        {/* the window reads 200 orders at most */}
        {view.items.length > 0 && mos.length <= 200 && (
          <button type="button" onClick={() => setOpen(true)} className="btn btn-ghost btn-sm ms-auto" title="Open the order's material window — each order's figures and what every closing took">
            <BrickWall size={13} aria-hidden />Material window
          </button>
        )}
      </div>
      {parts.length === 0 ? (
        <TableEmpty
          title="No material for this order yet"
          hint="No BOM is kept for its parts, no figure is set and nothing was closed with material."
        />
      ) : (
        <TableFrame>
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wide text-muted border-b border-border/40">
                <th className="px-4 py-2">Part</th>
                <th className="px-4 py-2">Code</th>
                <th className="px-4 py-2">Material</th>
                <th className="px-4 py-2 text-end" title="What the BOM gives one unit">BOM / unit</th>
                <th className="px-4 py-2 text-end" title="The figure set now for one unit">Set / unit</th>
                <th className="px-4 py-2 text-end" title="The units closed with this material">Closed</th>
                <th className="px-4 py-2 text-end" title="What those closed units took in all">Used</th>
                <th className="px-4 py-2 text-end" title="Used against the BOM for the same units">vs BOM</th>
              </tr>
            </thead>
            <tbody>
              {parts.flatMap(({ it, rows }) => rows.map((r, i) => (
                <tr key={`${it.item}|${r.code}`} className="border-t border-border/40 hover:bg-brand-light/20">
                  {i === 0 && <td rowSpan={rows.length} className="px-4 py-2 align-top whitespace-nowrap"><b>{it.item}</b> <span className="text-muted text-xs">{it.product}</span></td>}
                  <td className="px-4 py-2 ltr font-bold whitespace-nowrap select-all">{r.code}</td>
                  <td className="px-4 py-2 text-xs text-muted">{r.name || "—"}</td>
                  <td className="px-4 py-2 text-end tabnum">{r.bomPerUnit !== null ? formatNumber(r.bomPerUnit, FIELD_DP.factor) : <span className="text-muted" title="Not on the BOM">off BOM</span>}</td>
                  <td className="px-4 py-2 text-end tabnum font-bold">
                    {r.perUnit !== null ? formatNumber(r.perUnit, FIELD_DP.factor)
                      : r.mixed ? <span className="text-warn-fg" title="The orders are set at different figures, or only some are set — the material window shows each">mixed</span>
                      : <span className="text-muted" title="No figure is set">—</span>}
                  </td>
                  <td className="px-4 py-2 text-end tabnum">{r.closedUnits > 0 ? formatNumber(r.closedUnits, 0) : <span className="text-muted">—</span>}</td>
                  <td className="px-4 py-2 text-end tabnum font-bold">{r.closedUnits > 0 ? formatNumber(r.used, FIELD_DP.sheets) : <span className="text-muted">—</span>}</td>
                  <td className={`px-4 py-2 text-end tabnum font-semibold ${varianceTone(r.variance)}`}>{varianceText(r.variance)}</td>
                </tr>
              )))}
            </tbody>
          </table>
        </TableFrame>
      )}
      {open && <MoMaterialWindow mos={mos} items={[...MO_MATERIAL_ITEMS]} label={label} onClose={() => { setOpen(false); router.refresh(); }} />}
    </section>
  );
}
