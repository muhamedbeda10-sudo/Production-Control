"use client";

import { Fragment, useEffect, useState } from "react";
import { ArrowLeft, Puzzle } from "lucide-react";
import { Modal } from "@/components/Modal";
import { Button, EmptyState, Kpi, KpiStrip, Segmented } from "@/components/primitives";
import { ErrorState, TableFrame } from "@/components/DataTable";
import { Badge } from "@/components/Badge";
import { bomPartsAction, orderPartsAction } from "@/app/tracker/orderPartsActions";
import { partsState, partsSummary, type PartsState } from "@/lib/tracking/orderPartsSummary";
import { formatDate, formatQty } from "@/lib/domain/format";
import type { OrderPart, OrderParts, OrderPartsStage } from "@/lib/tracking/engine/types";
import type { ProductLine } from "@/lib/domain/lines";

// The Parts window: an MO's (#390) or a BoM's over all its MOs (#404). Each component's stages to date (plan, whole units
// done, left) and, where a stage is recorded by Parts #, every part of the BoM's Parts Map: pieces per unit, needed, done,
// left, the pieces short for the next whole unit and the parts that hold it back. Opened from the Plan Tracker's menus
// (monthly and weekly) and from Trace. The figures are the engine's (the Details tab's blocks by name) and a BoM's their
// sum (lib/tracking/orderParts.ts); this only shows them.

/** Whose parts the window shows. */
export type PartsOf = { mo: string } | { bom: string };
type Show = "all" | "left";
type Loaded =
  | { kind: "mo"; blocks: OrderParts[]; bom: string | null; countedTo: string | null }
  | { kind: "bom"; total: OrderParts | null; blocks: OrderParts[]; countedTo: string | null }
  | { error: string } | null;

const STATE_LOOK: Record<PartsState, { tone: "success" | "danger" | "warning" | "neutral"; word: string }> = {
  done: { tone: "success", word: "Done" }, missing: { tone: "danger", word: "Missing" }, started: { tone: "warning", word: "In progress" }, idle: { tone: "neutral", word: "Not started" },
};
function StateBadge({ of }: { of: { left: number; done: number; missing?: boolean } }) {
  const st = STATE_LOOK[partsState(of)];
  return <Badge tone={st.tone} title={of.missing ? "This part holds the next whole unit back" : undefined}>{st.word}</Badge>;
}

const stageWord = (s: OrderPartsStage) => s.stage || "All stages done";
/** A part's pieces short for the next unit: a figure only for a part that makes the unit while units are left. */
const nextCell = (s: OrderPartsStage, p: OrderPart) => (p.key && s.left > 0 ? formatQty(p.next) : "—");

/** The rows of one block: a row per component x stage, its parts under it (only what is left when `show` is "left"); a
 *  BoM's (`pooled`) names no next unit on the stage row, each part's next unit being over the MOs that list it. */
function PartsTable({ block, show, name, pooled = false }: { block: OrderParts; show: Show; name: string; pooled?: boolean }) {
  const rows = block.components.flatMap((c) =>
    c.stages.map((s) => ({ c, s, parts: show === "left" ? s.parts.filter((p) => p.left > 0) : s.parts }))
      .filter(({ s, parts }) => show === "all" || s.left > 0 || parts.length > 0));
  if (!rows.length) return <EmptyState compact icon={Puzzle} title={show === "left" ? "Nothing left to make" : "No components on the plan"} />;
  return (
    <TableFrame density="own" enlarge={false}>
      <table className="erp-table grid-lines log-table w-full border-collapse">
        <caption className="sr-only">Components, stages and parts of {name}</caption>
        <thead>
          <tr>
            <th scope="col">Component · stage / part</th>
            <th scope="col" className="hidden sm:table-cell" title="Pieces of the part in one unit">Pcs / unit</th>
            <th scope="col" className="hidden sm:table-cell">Needed</th><th scope="col" className="hidden sm:table-cell">Done</th>
            <th scope="col" title="Pieces still to make for every unit left">Left</th>
            <th scope="col" title="Pieces still short to finish the next whole unit">Next unit</th>
            <th scope="col">State</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ c, s, parts }) => (
            <Fragment key={`${c.component}|${s.stage}`}>
              <tr className="font-semibold">
                <td className="log-wrap">{c.component} · {stageWord(s)}</td>
                <td className="hidden sm:table-cell text-muted">units</td>
                <td className="hidden sm:table-cell tabnum">{formatQty(s.plan)}</td>
                <td className="hidden sm:table-cell tabnum">{formatQty(s.done)}</td>
                <td className="tabnum">{formatQty(s.left)}</td>
                <td className="tabnum text-muted">{s.left > 0 && !pooled ? `unit ${formatQty(s.done + 1)}` : "—"}</td>
                <td><StateBadge of={s} /></td>
              </tr>
              {parts.map((p) => (
                <tr key={`${c.component}|${s.stage}|${p.no ?? p.name}`}>
                  <td className="log-wrap" title={`${formatQty(p.done)} of ${formatQty(p.needed)} done`}><span className="sr-only">{c.component} {stageWord(s)} </span>{p.no !== null && <b className="tabnum">#{p.no} </b>}{p.name || "—"}{!p.key && <span className="text-fine text-muted"> · not key</span>}</td>
                  <td className="hidden sm:table-cell tabnum">{formatQty(p.perUnit)}</td>
                  <td className="hidden sm:table-cell tabnum">{formatQty(p.needed)}</td>
                  <td className="hidden sm:table-cell tabnum">{formatQty(p.done)}</td>
                  <td className="tabnum">{formatQty(Math.max(p.left, 0))}</td>
                  <td className={`tabnum ${p.missing ? "text-bad-fg font-semibold" : ""}`}>{nextCell(s, p)}</td>
                  <td><StateBadge of={p} /></td>
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
    </TableFrame>
  );
}

/** A block's head figures. */
function BlockHead({ b, label, mos }: { b: OrderParts; label: string; mos?: number }) {
  const t = partsSummary(b);
  return (
    <KpiStrip tight label={label}>
      {mos !== undefined ? <Kpi label="MOs" value={mos} /> : <Kpi label="Plan month" value={b.month || "—"} />}
      <Kpi label="Plan qty" value={b.plannedQty} />
      {mos === undefined && <Kpi label="Status" value={b.status || "—"} />}
      <Kpi label="Pieces left" value={t.left} hint="Pieces of the parts recorded by Parts # still to make, every stage" />
      <Kpi label="Missing" value={t.missing} tone={t.missing ? "text-bad-fg" : ""} hint="Parts that hold the next whole unit back" />
    </KpiStrip>
  );
}

/** A BoM's MOs, each opening its own window. */
function BomMos({ blocks, onOpen }: { blocks: OrderParts[]; onOpen: (mo: string) => void }) {
  return (
    <TableFrame density="own" enlarge={false}>
      <table className="erp-table grid-lines log-table w-full border-collapse">
        <caption className="sr-only">The BoM&apos;s MOs</caption>
        <thead>
          <tr><th scope="col">MO</th><th scope="col" className="hidden sm:table-cell">Plan month</th><th scope="col">Plan qty</th><th scope="col" className="hidden sm:table-cell">Status</th><th scope="col">Pieces left</th><th scope="col">Missing</th></tr>
        </thead>
        <tbody>
          {blocks.map((b) => {
            const t = partsSummary(b);
            return (
              <tr key={b.key}>
                <td><Button size="sm" variant="ghost" icon={Puzzle} onClick={() => onOpen(b.mo)} title={`Open the parts of ${b.mo}`}>{b.mo}</Button></td>
                <td className="hidden sm:table-cell">{b.month || "—"}</td>
                <td className="tabnum">{formatQty(b.plannedQty)}</td>
                <td className="hidden sm:table-cell">{b.status || "—"}</td>
                <td className="tabnum">{formatQty(t.left)}</td>
                <td className={`tabnum ${t.missing ? "text-bad-fg font-semibold" : ""}`}>{formatQty(t.missing)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </TableFrame>
  );
}

const NO_PARTS_NOTE = "No stage here is recorded by Parts # yet: its parts show once a paper names them, or once its BoM has a parts map.";

export function OrderPartsModal({ line, of: start, onClose }: { line: ProductLine; of: PartsOf; onClose: () => void }) {
  const [of, setOf] = useState<PartsOf>(start);
  const [from, setFrom] = useState<string | null>(null); // the BoM an MO's window was opened from (its Back)
  const [data, setData] = useState<Loaded>(null);
  const [attempt, setAttempt] = useState(0);
  const [show, setShow] = useState<Show>("all");
  const target = "mo" in of ? of.mo : of.bom;
  const isMo = "mo" in of;
  useEffect(() => {
    let live = true;
    const read = isMo
      ? orderPartsAction({ line, mo: target }).then((r) => (r.ok ? { kind: "mo" as const, ...r.data } : { error: r.error }))
      : bomPartsAction({ line, bom: target }).then((r) => (r.ok ? { kind: "bom" as const, ...r.data } : { error: r.error }));
    read.then((d) => { if (live) setData(d); })
      .catch(() => { if (live) setData({ error: "Could not read the parts — try again." }); });
    return () => { live = false; };
  }, [line, isMo, target, attempt]);

  const go = (next: PartsOf, back: string | null) => { setData(null); setFrom(back); setOf(next); };
  const ok = data && "kind" in data ? data : null;
  const first = ok?.kind === "mo" ? ok.blocks[0] : undefined;
  const moBom = ok?.kind === "mo" ? ok.bom : null;
  const sub = ok ? [first?.fgBom, first?.soi && `SOI ${first.soi}`, ok.kind === "bom" && "every MO of this BoM", ok.countedTo ? `papers to ${formatDate(ok.countedTo)}` : ""].filter(Boolean).join(" · ") : undefined;
  const showPick = <Segmented<Show> label="Show" value={show} onChange={setShow} options={[{ value: "all", label: "Everything" }, { value: "left", label: "What is left" }]} />;
  return (
    <Modal title={isMo ? `Parts — ${target}` : `BoM parts — ${target}`} sub={sub || undefined} icon={Puzzle} onClose={onClose} width="max-w-5xl" focusField={false}>
      {from && isMo && (
        <div className="mb-3"><Button size="sm" variant="ghost" icon={ArrowLeft} onClick={() => go({ bom: from }, null)}>Back to {from}</Button></div>
      )}
      {data === null ? <p className="text-muted" role="status">Reading the parts…</p>
        : "error" in data ? <ErrorState title="The parts could not be read" detail={data.error} onRetry={() => { setData(null); setAttempt((a) => a + 1); }} />
        : data.kind === "mo" ? (
          !data.blocks.length ? <EmptyState icon={Puzzle} title="This MO is not on the plan" hint="Only an MO of this line's plan has parts to show." />
          : (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center gap-2">
                {showPick}
                {moBom && <Button size="sm" variant="ghost" icon={Puzzle} onClick={() => go({ bom: moBom }, null)} title="The parts of every MO of this BoM, summed">Whole BoM</Button>}
              </div>
              {data.blocks.map((b) => (
                <section key={b.key} className="flex flex-col gap-2" aria-label={`${b.month} plan`}>
                  <BlockHead b={b} label={`${b.mo} ${b.month}`} />
                  <PartsTable block={b} show={show} name={b.mo || b.soi} />
                </section>
              ))}
              {!data.blocks.some((b) => partsSummary(b).partLines) && <p className="text-fine text-muted">{NO_PARTS_NOTE}</p>}
            </div>
          ))
        : !data.total ? <EmptyState icon={Puzzle} title="This BoM has no MO on the plan" hint="Only a BoM with MOs on this line's plan has parts to show." />
        : (
          <div className="flex flex-col gap-4">
            {showPick}
            <section className="flex flex-col gap-2" aria-label="The whole BoM">
              <BlockHead b={data.total} label={`${target} all MOs`} mos={data.blocks.length} />
              <p className="text-fine text-muted">Every MO&apos;s figures summed; the next unit counts the BoM&apos;s pieces together, as if any MO could take them.</p>
              <PartsTable block={data.total} show={show} name={target} pooled />
              {!partsSummary(data.total).partLines && <p className="text-fine text-muted">{NO_PARTS_NOTE}</p>}
            </section>
            <section className="flex flex-col gap-2" aria-label="Its MOs">
              <h3 className="text-sm font-semibold">Its MOs</h3>
              <BomMos blocks={data.blocks} onOpen={(mo) => go({ mo }, target)} />
            </section>
          </div>
        )}
    </Modal>
  );
}
