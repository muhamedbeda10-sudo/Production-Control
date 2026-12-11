"use client";

import { Fragment, useEffect, useState } from "react";
import { Puzzle } from "lucide-react";
import { Modal } from "@/components/Modal";
import { EmptyState, Kpi, KpiStrip, Segmented } from "@/components/primitives";
import { ErrorState, TableFrame } from "@/components/DataTable";
import { Badge } from "@/components/Badge";
import { orderPartsAction } from "@/app/tracker/orderPartsActions";
import { partsState, partsSummary, type PartsState } from "@/lib/tracking/orderPartsSummary";
import { formatDate, formatQty } from "@/lib/domain/format";
import type { OrderParts, OrderPartsStage } from "@/lib/tracking/engine/types";
import type { ProductLine } from "@/lib/domain/lines";

// An MO's Parts window (#390): each component's stages to date (plan, whole units done, left) and, where a stage is
// recorded by Parts #, every part of the BoM's Parts Map: pieces per unit, needed, done, left, and the parts that hold
// the next whole unit back. Opened from the MO's menu on the Plan Tracker (monthly and weekly) and from Trace. The
// figures are the engine's (the Details tab's blocks by name); this only shows them.

type Show = "all" | "left";
type Loaded = { blocks: OrderParts[]; countedTo: string | null } | { error: string } | null;

const STATE_LOOK: Record<PartsState, { tone: "success" | "danger" | "warning" | "neutral"; word: string }> = {
  done: { tone: "success", word: "Done" }, missing: { tone: "danger", word: "Missing" }, started: { tone: "warning", word: "In progress" }, idle: { tone: "neutral", word: "Not started" },
};
function StateBadge({ of }: { of: { left: number; done: number; missing?: boolean } }) {
  const st = STATE_LOOK[partsState(of)];
  return <Badge tone={st.tone} title={of.missing ? "This part holds the next whole unit back" : undefined}>{st.word}</Badge>;
}

const stageWord = (s: OrderPartsStage) => s.stage || "All stages done";

/** The rows of one block: a row per component x stage, its parts under it (only what is left when `show` is "left"). */
function PartsTable({ block, show }: { block: OrderParts; show: Show }) {
  const rows = block.components.flatMap((c) =>
    c.stages.map((s) => ({ c, s, parts: show === "left" ? s.parts.filter((p) => p.left > 0) : s.parts }))
      .filter(({ s, parts }) => show === "all" || s.left > 0 || parts.length > 0));
  if (!rows.length) return <EmptyState compact icon={Puzzle} title={show === "left" ? "Nothing left to make" : "No components on the plan"} />;
  return (
    <TableFrame density="own" enlarge={false}>
      <table className="erp-table grid-lines log-table w-full border-collapse">
        <caption className="sr-only">Components, stages and parts of {block.mo || block.soi}</caption>
        <thead>
          <tr>
            <th scope="col">Component · stage / part</th>
            <th scope="col" className="hidden sm:table-cell" title="Pieces of the part in one unit">Pcs / unit</th>
            <th scope="col" className="hidden sm:table-cell">Needed</th><th scope="col" className="hidden sm:table-cell">Done</th><th scope="col">Left</th><th scope="col">State</th>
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
                <td><StateBadge of={s} /></td>
              </tr>
              {parts.map((p) => (
                  <tr key={`${c.component}|${s.stage}|${p.no ?? p.name}`}>
                    <td className="log-wrap" title={`${formatQty(p.done)} of ${formatQty(p.needed)} done`}><span className="sr-only">{c.component} {stageWord(s)} </span>{p.no !== null && <b className="tabnum">#{p.no} </b>}{p.name || "—"}{!p.key && <span className="text-fine text-muted"> · not key</span>}</td>
                    <td className="hidden sm:table-cell tabnum">{formatQty(p.perUnit)}</td>
                    <td className="hidden sm:table-cell tabnum">{formatQty(p.needed)}</td>
                    <td className="hidden sm:table-cell tabnum">{formatQty(p.done)}</td>
                    <td className="tabnum">{formatQty(Math.max(p.left, 0))}</td>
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

export function OrderPartsModal({ line, mo, onClose }: { line: ProductLine; mo: string; onClose: () => void }) {
  const [data, setData] = useState<Loaded>(null);
  const [attempt, setAttempt] = useState(0);
  const [show, setShow] = useState<Show>("all");
  useEffect(() => {
    let live = true;
    orderPartsAction({ line, mo })
      .then((r) => { if (live) setData(r.ok ? r.data : { error: r.error }); })
      .catch(() => { if (live) setData({ error: "Could not read the parts — try again." }); });
    return () => { live = false; };
  }, [line, mo, attempt]);

  const ok = data && "blocks" in data ? data : null;
  const blocks = (ok?.blocks ?? []).map((b) => ({ b, t: partsSummary(b) }));
  const first = blocks[0]?.b;
  const sub = first ? [first.fgBom, first.soi && `SOI ${first.soi}`, ok?.countedTo ? `papers to ${formatDate(ok.countedTo)}` : ""].filter(Boolean).join(" · ") : undefined;
  return (
    <Modal title={`Parts — ${mo}`} sub={sub} icon={Puzzle} onClose={onClose} width="max-w-5xl" focusField={false}>
      {data === null ? <p className="text-muted" role="status">Reading the parts…</p>
        : "error" in data ? <ErrorState title="The parts could not be read" detail={data.error} onRetry={() => { setData(null); setAttempt((a) => a + 1); }} />
        : !blocks.length ? <EmptyState icon={Puzzle} title="This MO is not on the plan" hint="Only an MO of this line's plan has parts to show." />
        : (
          <div className="flex flex-col gap-4">
            <Segmented<Show> label="Show" value={show} onChange={setShow} options={[{ value: "all", label: "Everything" }, { value: "left", label: "What is left" }]} />
            {blocks.map(({ b, t }) => {
              return (
                <section key={b.key} className="flex flex-col gap-2" aria-label={`${b.month} plan`}>
                  <KpiStrip tight label={`${b.mo} ${b.month}`}>
                    <Kpi label="Plan month" value={b.month || "—"} />
                    <Kpi label="Plan qty" value={b.plannedQty} />
                    <Kpi label="Status" value={b.status || "—"} />
                    <Kpi label="Pieces left" value={t.left} hint="Pieces of the parts recorded by Parts # still to make, every stage" />
                    <Kpi label="Missing" value={t.missing} tone={t.missing ? "text-bad-fg" : ""} hint="Parts that hold the next whole unit back" />
                  </KpiStrip>
                  <PartsTable block={b} show={show} />
                </section>
              );
            })}
            {!blocks.some(({ t }) => t.partLines) && (
              <p className="text-fine text-muted">No stage of this MO is recorded by Parts # yet: its parts show once a paper names them, or once its BoM has a parts map.</p>
            )}
          </div>
        )}
    </Modal>
  );
}

