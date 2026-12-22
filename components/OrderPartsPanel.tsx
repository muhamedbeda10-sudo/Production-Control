"use client";

import { NO_PARTS_NOTE } from "@/lib/domain/trackerView";
import { componentName } from "@/lib/domain/componentName";
import { Fragment, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { partsMapHref } from "@/lib/domain/links";
import { Puzzle } from "lucide-react";
import { SidePanel } from "@/components/SidePanel";
import { Button, EmptyState, Kpi, KpiStrip, Segmented } from "@/components/primitives";
import { ErrorState, TableFrame } from "@/components/DataTable";
import { PartsStateBadge } from "@/components/PartsStateBadge";
import { bomPartsAction, orderPartsAction } from "@/app/tracker/orderPartsActions";
import { partsState, partsSummary } from "@/lib/tracking/orderPartsSummary";
import { formatDate, formatQty } from "@/lib/domain/format";
import type { OrderParts, OrderPartsStage } from "@/lib/tracking/engine/types";
import type { ProductLine } from "@/lib/domain/lines";
import { shortWords, stageWaits, type StageWait } from "@/lib/domain/rules/stageWaits";

// The parts beside the list: an MO's (#390) or a BoM's over all its MOs (#404). Each component's stages to date (plan, whole units
// done, left) and, where a stage is recorded by Parts #, every part of the BoM's Parts Map: pieces per unit, needed, done,
// left, the pieces short for the next whole unit and the parts that hold it back. Opened from the Plan Tracker's menus
// (monthly and weekly), its figures also Trace's Progress tab (#1172). The figures are the engine's (the Details tab's blocks by name) and a BoM's their
// sum (lib/tracking/orderParts.ts); this only shows them.

/** Whose parts the window shows. */
export type PartsOf = { mo: string } | { bom: string };
type Show = "all" | "left";

function StateBadge({ of }: { of: { left: number; done: number; missing?: boolean } }) {
  return <PartsStateBadge state={partsState(of)} title={of.missing ? "This part holds the next whole unit back" : undefined} />;
}

const stageWord = (s: OrderPartsStage) => s.stage || "All stages done";

/** A stage's wait in words (#475): units ready from the stage before, or the stage (and its parts) it waits on. */
export function WaitCell({ w, lead = false }: { w: StageWait; lead?: boolean }) {
  if (w.kind === "done") return <span className="text-muted">—</span>;
  if (w.kind === "ready") return <span className="text-ok-fg font-semibold" title={`Made at ${w.from}, not here yet: ready to work`}>{formatQty(w.units)} ready from {w.from}</span>;
  const parts = shortWords(w.parts, formatQty);
  return <span title={parts ? `${w.on} counts its next whole unit only when these parts are made` : `Nothing ready from ${w.on} yet`}>{lead && !parts && "Waits on "}{w.on}{parts && <span className="text-bad-fg font-semibold"> needs {parts} for its next unit</span>}</span>;
}

/** The rows of one block: a row per component x stage, its parts under it (only what is left when `show` is "left"). On a
 *  phone the red Next unit stands for the State column and the wait sits under the stage's name. */
function PartsTable({ block, show, pieces }: { block: OrderParts; show: Show; /** Whether any part line is listed: with none, the table reads in whole units only (#1156). */ pieces: boolean }) {
  const name = block.mo || block.soi || block.fgBom;
  const rows = block.components.flatMap((c) => {
    const waits = stageWaits(c.stages);
    return c.stages.map((s, k) => ({ c, s, wait: waits[k], parts: show === "left" ? s.parts.filter((p) => p.left > 0) : s.parts }))
      .filter(({ s, parts }) => show === "all" || s.left > 0 || parts.length > 0);
  });
  const table = !rows.length ? <EmptyState compact icon={Puzzle} title={show === "left" ? "Nothing left to make" : "No components on the plan"} /> : (
    <TableFrame density="own" enlarge={false}>
      {/* lined up here (data-align-off): a stage row's "units" and "unit N" stand in figure columns */}
      <table className="erp-table grid-lines log-table w-full border-collapse" data-align-off>
        <caption className="sr-only">Components, stages and parts of {name}</caption>
        <thead>
          <tr>
            <th scope="col">Component · stage / part</th>
            {pieces && <th data-align="num" scope="col" className="hidden @xl:table-cell" title="Pieces of the part in one unit">Pcs / unit</th>}
            <th data-align="num" scope="col" className="hidden @xl:table-cell">Needed</th><th data-align="num" scope="col" className="hidden @xl:table-cell">Done</th>
            <th data-align="num" scope="col" title={pieces ? "Units (a part: pieces) still to make for every unit left" : "Units still to make"}>Left</th>
            {pieces && <th data-align="num" scope="col" title="Pieces still short to finish the next whole unit">Next unit</th>}
            <th scope="col" className="hidden @xl:table-cell" title="Units the stage before made that this stage can work now, or the stage and the parts it waits on">Waits on</th>
            <th data-align="mid" scope="col" className="hidden @xl:table-cell">State</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ c, s, wait, parts }) => (
            <Fragment key={`${c.component}|${s.stage}`}>
              <tr className="font-semibold">
                <td className="log-wrap">{componentName(c.component)} · {stageWord(s)}{wait.kind !== "done" && <span className="@xl:hidden block text-xs font-normal"><WaitCell w={wait} lead /></span>}</td>
                {pieces && <td data-align="num" className="hidden @xl:table-cell" aria-hidden />}
                <td data-align="num" className="hidden @xl:table-cell tabnum">{formatQty(s.plan)}</td>
                <td data-align="num" className="hidden @xl:table-cell tabnum">{formatQty(s.done)}</td>
                <td data-align="num" className="tabnum">{formatQty(s.left)}</td>
                {pieces && <td data-align="num" className="tabnum text-muted">{s.nextUnit === null ? "" : `unit ${formatQty(s.nextUnit)}`}</td>}
                <td className="hidden @xl:table-cell log-wrap text-xs font-normal"><WaitCell w={wait} /></td>
                <td data-align="mid" className="hidden @xl:table-cell"><StateBadge of={s} /></td>
              </tr>
              {parts.map((p) => (
                <tr key={`${c.component}|${s.stage}|${p.no ?? p.name}|${p.perUnit}`}>
                  <td className="log-wrap" title={`${formatQty(p.done)} of ${formatQty(p.needed)} done`}><span className="sr-only">{componentName(c.component)} {stageWord(s)} </span>{p.no !== null && <b className="tabnum">#{p.no} </b>}{p.name || "—"}{!p.key && <span className="text-fine text-muted"> · not key</span>}</td>
                  <td data-align="num" className="hidden @xl:table-cell tabnum">{formatQty(p.perUnit)}</td>
                  <td data-align="num" className="hidden @xl:table-cell tabnum">{formatQty(p.needed)}</td>
                  <td data-align="num" className="hidden @xl:table-cell tabnum">{formatQty(p.done)}</td>
                  <td data-align="num" className="tabnum">{formatQty(Math.max(p.left, 0))}</td>
                  <td data-align="num" className={`tabnum ${p.missing ? "text-bad-fg font-semibold" : ""}`}>{p.next === null ? "—" : formatQty(p.next)}</td>
                  <td className="hidden @xl:table-cell" aria-hidden />
                  <td data-align="mid" className="hidden @xl:table-cell"><StateBadge of={p} /></td>
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
    </TableFrame>
  );
  return <>{table}<OutsideNote block={block} /></>;
}

/** What the unit does not count (#871: a TR Mono Frame, Drain Valve, made outside): one line, information only. */
export function OutsideNote({ block }: { block: OrderParts }) {
  if (!block.outside.length) return null;
  const said = block.outside.map((x) => `${componentName(x.component)} ${formatQty(x.done)} of ${formatQty(x.plan)} ${x.stage === "Delivery" ? "supplied" : x.stage.toLowerCase()}`);
  return <p className="text-fine text-muted">Not counted in the unit (made outside), for information: {said.join(" · ")}{block.outside.some((x) => x.stage === "Delivery") && " per the MTR"}.</p>;
}

/** A stage still open whose parts no Parts # line lists: the note on why its parts are not shown. */
export const openWithoutParts = (b: OrderParts) => b.components.some((c) => c.stages.some((s) => s.left > 0 && !s.parts.length && s.stage !== "Delivery"));

export type Summed = { b: OrderParts; t: ReturnType<typeof partsSummary> };
const summed = (b: OrderParts): Summed => ({ b, t: partsSummary(b) });

/** A block's head figures; a BoM's (`mos`) counts its MOs where an MO's names its month and status. With no part line
 *  (`pieces` false) it reads in whole units: no pieces to count (#1156). */
function BlockHead({ b, t, label, mos, pieces }: Summed & { label: string; mos?: number; pieces: boolean }) {
  return (
    <KpiStrip tight label={label}>
      {mos !== undefined ? <Kpi label="MOs" value={mos} /> : <Kpi label="Plan month" value={b.month || "—"} />}
      <Kpi label="Plan qty" value={b.plannedQty} />
      {mos === undefined && <Kpi label="Status" value={b.status || "—"} />}
      <Kpi label="Units left" value={t.unitsLeft} hint="Units not through their last stage yet: the component furthest behind" />
      {pieces && <Kpi label="Pieces left" value={t.left} hint="Pieces of the parts recorded by Parts # still to make, every stage" />}
      {pieces && <Kpi label="Missing" value={t.missing} tone={t.missing ? "text-bad-fg" : ""} hint="Parts that hold the next whole unit back" />}
    </KpiStrip>
  );
}


/** An MO's blocks (one per plan month), with the way to its BoM's window. */
function MoParts({ line, blocks, bom, show, showPick, onBom }: { line: ProductLine; blocks: Summed[]; bom: string | null; show: Show; showPick: React.ReactNode; onBom: (bom: string) => void }) {
  if (!blocks.length) return <EmptyState icon={Puzzle} title="This MO is not on the plan" hint="Only an MO of this line's plan has parts to show." />;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {showPick}
        {bom && <Button size="sm" variant="ghost" icon={Puzzle} onClick={() => onBom(bom)} title="The parts of every MO of this BoM, summed">Whole BoM</Button>}
        {bom && <Link className="fl-link" href={partsMapHref(line, bom)}>Open the parts map</Link>}
      </div>
      {blocks.map(({ b, t }) => (
        <section key={b.key} className="flex flex-col gap-2" aria-label={`${b.month} plan`}>
          <BlockHead b={b} t={t} label={`${b.mo} ${b.month}`} pieces={t.partLines > 0} />
          <PartsTable block={b} show={show} pieces={t.partLines > 0} />
        </section>
      ))}
      {!blocks.some(({ t }) => t.partLines) && blocks.some(({ b }) => openWithoutParts(b)) && <p className="text-fine text-muted">{NO_PARTS_NOTE}</p>}
    </div>
  );
}

/** A BoM's sum over its MOs, and its MOs, each opening its own window. */
function BomParts({ line, bom, total, blocks, show, showPick, onMo }: { line: ProductLine; bom: string; total: Summed | null; blocks: Summed[]; show: Show; showPick: React.ReactNode; onMo: (mo: string) => void }) {
  if (!total) return <EmptyState icon={Puzzle} title="This BoM has no MO on the plan" hint="Only a BoM with MOs on this line's plan has parts to show." />;
  const pieces = total.t.partLines > 0;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {showPick}
        {bom && <Link className="fl-link" href={partsMapHref(line, bom)}>Open the parts map</Link>}
      </div>
            <section className="flex flex-col gap-2" aria-label="The whole BoM">
        <BlockHead {...total} label={`${total.b.fgBom} all MOs`} mos={blocks.length} pieces={pieces} />
        <p className="text-fine text-muted">{pieces ? "Every MO's figures summed. A part counts only the MOs that list it (recorded by Parts #), and its next unit pools their pieces, as if any of them could take them." : "Every MO's figures summed, in whole units."}</p>
        <PartsTable block={total.b} show={show} pieces={pieces} />
        {!total.t.partLines && openWithoutParts(total.b) && <p className="text-fine text-muted">{NO_PARTS_NOTE}</p>}
      </section>
      <section className="flex flex-col gap-2" aria-label="Its MOs">
        <h3 className="text-sm font-semibold">Its MOs</h3>
        <TableFrame density="own" enlarge={false}>
          <table className="erp-table grid-lines log-table w-full border-collapse">
            <caption className="sr-only">The BoM&apos;s MOs</caption>
            <thead>
              <tr><th scope="col">MO</th><th scope="col" className="hidden @xl:table-cell">Plan month</th><th scope="col">Plan qty</th><th scope="col" className="hidden @xl:table-cell">Status</th><th scope="col" title="Units not through their last stage yet">Units left</th>{pieces && <th scope="col">Pieces left</th>}{pieces && <th scope="col">Missing</th>}</tr>
            </thead>
            <tbody>
              {blocks.map(({ b, t }) => (
                <tr key={b.key}>
                  <td><Button size="sm" variant="ghost" icon={Puzzle} onClick={() => onMo(b.mo)} title={`Open the parts of ${b.mo}`}>{b.mo}</Button></td>
                  <td className="hidden @xl:table-cell">{b.month || "—"}</td>
                  <td className="tabnum">{formatQty(b.plannedQty)}</td>
                  <td className="hidden @xl:table-cell">{b.status || "—"}</td>
                  <td className="tabnum">{formatQty(t.unitsLeft)}</td>
                  {pieces && <td className="tabnum">{formatQty(t.left)}</td>}
                  {pieces && <td className={`tabnum ${t.missing ? "text-bad-fg font-semibold" : ""}`}>{formatQty(t.missing)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </TableFrame>
      </section>
    </div>
  );
}

// the parts maps' editor, loaded when the map is asked for (docs/performance.md 3)
const PartsMaps = dynamic(() => import("@/components/report/PartsMaps").then((m) => m.PartsMaps), {
  loading: () => <p className="text-sm text-muted" role="status">Reading the parts map…</p>,
});

/** The BoM's parts map on the order's page (Beda 17-12, #1172), edited as on Setup › Parts maps. */
export function MapHere({ line, bom }: { line: ProductLine; bom: string | null }) {
  return bom ? <PartsMaps inline line={line} initialModel={bom} /> : <EmptyState compact icon={Puzzle} title="No BoM to show the map of" />;
}

export type Loaded =
  | { kind: "mo"; blocks: Summed[]; bom: string | null; countedTo: string | null }
  | { kind: "bom"; total: Summed | null; blocks: Summed[]; countedTo: string | null }
  | { error: string } | null;

/** An MO's or a BoM's parts as the server reads them (the engine's blocks, a BoM's summed), and a way to read them again. */
export function usePartsData(line: ProductLine, of: PartsOf): { data: Loaded; retry: () => void } {
  const [got, setGot] = useState<{ key: string; data: Loaded } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [isMo, target] = "mo" in of ? [true, of.mo] : [false, of.bom];
  // what is asked: an answer to anything else (an earlier pick, an earlier attempt) reads as not loaded yet
  const key = `${line}|${isMo ? "mo" : "bom"}|${target}|${attempt}`;
  useEffect(() => {
    let live = true;
    const read: Promise<Loaded> = isMo
      ? orderPartsAction({ line, mo: target }).then((r) => (r.ok ? { kind: "mo", ...r.data, blocks: r.data.blocks.map(summed) } : { error: r.error }))
      : bomPartsAction({ line, bom: target }).then((r) => (r.ok ? { kind: "bom", ...r.data, total: r.data.total && summed(r.data.total), blocks: r.data.blocks.map(summed) } : { error: r.error }));
    read.then((d) => { if (live) setGot({ key, data: d }); })
      .catch(() => { if (live) setGot({ key, data: { error: "Could not read the parts — try again." } }); });
    return () => { live = false; };
  }, [line, isMo, target, key]);
  return { data: got?.key === key ? got.data : null, retry: () => setAttempt((a) => a + 1) };
}

/** The window's content for `start` and what it heads with: an MO's or a BoM's, the way to the other kept inside. */
function usePartsView(line: ProductLine, start: PartsOf) {
  const [of, setOf] = useState<PartsOf>(start);
  const { data, retry } = usePartsData(line, of);
  const [show, setShow] = useState<Show>("all");
  const [isMo, target] = "mo" in of ? [true, of.mo] : [false, of.bom];
  const head = data && "kind" in data ? (data.kind === "mo" ? data.blocks[0]?.b : data.total?.b) : undefined;
  const sub = data && "kind" in data
    ? [data.kind === "mo" ? head?.fgBom : "every MO of this BoM", head?.soi && `SOI ${head.soi}`, data.countedTo ? `papers to ${formatDate(data.countedTo)}` : ""].filter(Boolean).join(" · ")
    : "";
  const showPick = <Segmented<Show> tabs label="Show" value={show} onChange={setShow} options={[{ value: "all", label: "Everything" }, { value: "left", label: "What is left" }]} />;
  const body = data === null ? <p className="text-muted" role="status">Reading the parts…</p>
    : "error" in data ? <ErrorState title="The parts could not be read" detail={data.error} onRetry={retry} />
    : data.kind === "mo" ? <MoParts line={line} blocks={data.blocks} bom={data.bom} show={show} showPick={showPick} onBom={(bom) => setOf({ bom })} />
    : <BomParts line={line} bom={target} total={data.total} blocks={data.blocks} show={show} showPick={showPick} onMo={(mo) => setOf({ mo })} />;
  return { title: isMo ? `Parts of ${target}` : `Parts of BoM ${target}`, sub, body };
}

/** The list stays usable beside the panel: another order picked there is another panel, not the first one's state. */
export function OrderPartsPanel(p: { line: ProductLine; of: PartsOf; onClose: () => void }) {
  return <PartsPanel key={`${p.line}|${"mo" in p.of ? `mo|${p.of.mo}` : `bom|${p.of.bom}`}`} {...p} />;
}

function PartsPanel({ line, of, onClose }: { line: ProductLine; of: PartsOf; onClose: () => void }) {
  const v = usePartsView(line, of);
  return (
    <SidePanel wide title={v.title} sub={v.sub || undefined} onClose={onClose}>
      {/* its tables show the columns the panel has room for, not the window */}
      <div className="@container">{v.body}</div>
    </SidePanel>
  );
}
