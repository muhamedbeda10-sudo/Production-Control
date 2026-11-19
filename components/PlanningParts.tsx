"use client";

import { useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useHrefWith, useSetParams } from "@/components/useSetParam";
import { DeptFilter } from "@/components/DeptFilter";
import { UrlDateSlicer } from "@/components/UrlDateSlicer";
import { CheckCircle2, Factory, Info, Layers } from "lucide-react";
import { LINE_ICON } from "@/components/icons";
import { Badge, type BadgeTone } from "@/components/Badge";
import { FilterSelect, PhoneFold, SearchBox } from "@/components/FilterControls";
import { Modal } from "@/components/Modal";
import { TableFrame, Th, useSheet } from "@/components/DataTable";
import { EmptyState } from "@/components/primitives";
import { TONE_CELL, fmt, signed } from "@/components/charts/kit";
import { formatDate, formatDayShort } from "@/lib/domain/format";
import { ITEM_NAME, ITEMS } from "@/lib/domain/constants";
import { WORK_CENTRE_LABEL } from "@/lib/domain/shifts";
import { LV_FAMILIES, LV_FAMILY_LABEL } from "@/lib/domain/lv";
import {
  FAMILY_PARAM, LOAD_STATE_LABEL, PLANNING_SCOPES, PLANNING_SCOPE_LABEL, RISK_LABEL, type PlanningScope, isPlanningDetail, showsLv, showsTr,
  type AtRiskRow, type LoadMatrixRow, type LoadState, type PlanningDetail, type PlanningFilters, type RiskStatus,
} from "@/lib/domain/planningDashboard";
import { CLEARED } from "@/lib/domain/dashboardLayout";
import type { ProductionRequest } from "@/lib/domain/productionDashboard";
import type { CellValue, SheetCols } from "@/lib/domain/sheet";
import { TableExport } from "@/components/TableExport";

// The dashboard's plan parts, shared by its plant totals and its two line
// sections: the one bar of the page (the line first, the department, each
// line's filters, the floor's period, how current the page is and its popups
// at the end), the strip
// that says what the figures rest on, the load against the capacity day by
// day, the lines at risk, and the popup with the rows behind a figure. Every
// choice is written to the address (lib/domain/planningDashboard.ts), so a
// link, a reload and the back button keep it.

/** The figure whose rows are open (?detail=), read and written in the browser:
 *  the rows are on the page already, so opening or closing one asks the server
 *  nothing (Next keeps useSearchParams in step with history.pushState). A link
 *  still names it, so a new tab or a shared address opens it too. */
export function useDetail() {
  const raw = useSearchParams().get("detail") ?? "";
  const hrefWith = useHrefWith();
  const urlWith = (key: PlanningDetail | null) => hrefWith({ detail: key });
  return {
    detail: isPlanningDetail(raw) ? raw : null,
    /** A link's props that open the rows in place (a modified click still opens a new tab). */
    open: (key: PlanningDetail) => ({
      href: urlWith(key),
      onClick: (e: React.MouseEvent<HTMLAnchorElement>) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        e.preventDefault();
        window.history.pushState(null, "", urlWith(key));
      },
    }),
    close: () => window.history.pushState(null, "", urlWith(null)),
  };
}

/** Go to the page with some of its parameters set (null clears one), the
 *  rest of the address kept — a popup open is closed by any other choice. */
/** Any choice closes the rows open over the page — the plan's figure (?detail=) and the floor's (?focus=, ?day=). */
const CLOSE_POPUPS = { detail: null, focus: null, day: null } as const;

function useGo() {
  const setParams = useSetParams();
  return (set: Record<string, string | null>) => setParams({ ...CLOSE_POPUPS, ...set });
}

// ---------------------------------------------------------------- the bar

/** The dashboard's one bar: the line first, the floor's period, the
 *  department, each line's plan filters — then how current the page is and its
 *  popups (`actions`). Without the floor's figures there is no period: a
 *  plain toolbar. */
/** The scope switch's icons: the whole plant, or one line's own. */
function ScopeIcon({ scope }: { scope: PlanningScope }) {
  const Icon = scope === "all" ? Factory : LINE_ICON[scope === "tr" ? "TR" : "LV"];
  return <Icon size={16} aria-hidden />;
}

export function DashboardBar({ f, req, plan = true, planNos, currentPlan, activePlan, asOf, period, actions, hiddenFilters = [], explicitAll = false }: {
  f: PlanningFilters;
  /** Whether the plan's sections are on the page — without them, their filters are not offered. */
  plan?: boolean;
  /** The floor's side of the same address — its line, department and centre are the bar's. */
  req: Pick<ProductionRequest, "scope" | "trDept" | "lvDept" | "centre" | "fromISO" | "toISO">;
  /** The transformers' weekly plans, newest first, the plan of today's week
   *  (what shows when none is picked), and the one on screen. */
  planNos: readonly number[];
  currentPlan: number | null;
  activePlan: number | null;
  /** The factory's clock when the page was read. */
  asOf: string;
  /** The floor's period slicer — null when the account does not see Shifts. */
  period: { min: string; max: string; today: string; marks: readonly string[]; defaultRange: { label: string; from: string; to: string } } | null;
  actions?: ReactNode;
  /** The controls the layout hides (lib/domain/dashboardLayout.ts: scope, dept, plan, item, q, family, period). */
  hiddenFilters?: readonly string[];
  /** The layout holds defaults for a bare address: "All" and a cleared choice write a value of their own (CLEARED), never the bare address. */
  explicitAll?: boolean;
}) {
  const go = useGo();
  const hrefWith = useHrefWith();
  const on = (id: string) => !hiddenFilters.includes(id);
  const cleared = explicitAll ? CLEARED : null;
  const dept = req.scope === "LV" ? (req.lvDept === "all" ? "" : req.lvDept) : req.trDept === "all" ? "" : req.trDept;
  const lineSwitch = on("scope") && (
    <nav className="seg" aria-label="Line shown">
      {PLANNING_SCOPES.map((s) => (
        <Link key={s} scroll={false} aria-current={f.scope === s ? "page" : undefined} className={`seg-icon ${f.scope === s ? "on" : ""}`}
          title={PLANNING_SCOPE_LABEL[s]} aria-label={PLANNING_SCOPE_LABEL[s]}
          // a new line drops the department, which named the old one
          href={hrefWith({ ...CLOSE_POPUPS, scope: s === "all" ? cleared : s, dept: null, lvDept: null, centre: null })}>
          <ScopeIcon scope={s} />
        </Link>
      ))}
    </nav>
  );
  // a weekly plan other than this week's is on screen
  const otherPlan = !!activePlan && activePlan !== currentPlan;
  const filters = (
    <>
      {on("dept") && <DeptFilter scope={req.scope} dept={dept} lvDept={req.scope === "all" && req.lvDept !== "all" ? req.lvDept : ""} centre={req.centre ?? ""} onChange={go} />}
      {plan && showsTr(f) && (
        <>
          {on("plan") && planNos.length > 1 && (
            <FilterSelect label="TR plan" value={otherPlan ? String(activePlan) : ""} allLabel={`this week (${currentPlan})`}
              onChange={(v) => go({ plan: v || null })} options={planNos.filter((n) => n !== currentPlan).map((n) => ({ value: String(n), label: String(n) }))}
              title="The transformers' weekly plan — another week's shows its lines as they stand now" />
          )}
          {on("item") && <FilterSelect label="TR component" value={f.item ?? ""} onChange={(v) => go({ item: v || cleared })} options={ITEMS.map((i) => ({ value: i, label: ITEM_NAME[i] }))} />}
          {/* a new address (back, a link) starts the box afresh from it */}
          {on("q") && <PlanSearch key={f.q} q={f.q} />}
        </>
      )}
      {plan && showsLv(f) && on("family") && (
        <FilterSelect label="LV family" value={f.family === null ? "" : FAMILY_PARAM[f.family]} onChange={(v) => go({ family: v || cleared })}
          options={LV_FAMILIES.map((x) => ({ value: FAMILY_PARAM[x], label: LV_FAMILY_LABEL[x] }))} />
      )}
    </>
  );
  const end = (
    <span className="ms-auto max-sm:contents sm:flex flex-wrap items-center gap-2">
      <span className="text-xs text-muted tabnum whitespace-nowrap" title="The figures are read when the page opens — reload for the latest">
        As of {asOf}{activePlan ? ` · TR weekly plan ${activePlan}` : ""}
      </span>
      {actions}
    </span>
  );
  // what narrows the page beyond the line and the period — a phone folds these behind "Filters"
  const narrowed = !!dept || !!req.centre || !!f.item || !!f.q || f.family !== null || otherPlan;
  if (!period || !on("period")) return <div className="no-print toolbar toolbar-row">{lineSwitch}<PhoneFold active={narrowed}>{filters}</PhoneFold>{end}<TableExport /></div>;
  return (
    <UrlDateSlicer
      encoding="fromTo" from={req.fromISO} to={req.toISO} min={period.min} max={period.max} today={period.today} marks={period.marks} label="Period"
      presets={["yesterday", "thisWeek", "last14", "thisMonth", "lastMonth", "last30", "last90"]} defaultRange={period.defaultRange}
      start={lineSwitch} after={filters} afterActive={narrowed} end={end}
    />
  );
}

/** The plan's MO / BOM / SOI search: written to the address on Enter, cleared at once. */
function PlanSearch({ q: start }: { q: string }) {
  const go = useGo();
  const [q, setQ] = useState(start);
  return (
    <form role="search" className="max-sm:basis-full max-sm:w-full" onSubmit={(e) => { e.preventDefault(); go({ q: q.trim() || null }); }}>
      <SearchBox value={q} onChange={(v) => { setQ(v); if (!v && start) go({ q: null }); }} placeholder="TR plan: MO / BOM / SOI… (Enter)" wide />
    </form>
  );
}

// ---------------------------------------------------------------- the load against the capacity

const LOAD_CELL: Record<LoadState, string> = { short: TONE_CELL.bad, tight: TONE_CELL.warn, ok: "", unmeasured: "text-muted" };

/** Each centre a row, each coming working day a column: the std-hours due that
 *  day over what the centre can work a day, in the state of its running totals. */
export function LoadMatrix({ rows }: { rows: readonly LoadMatrixRow[] }) {
  const { open } = useDetail();
  const days = useMemo(() => rows[0]?.cells.map((c) => c.dayISO) ?? [], [rows]);
  // the heads sort and filter like a spreadsheet's: the centre, each day's due hours, the shortfall
  const cols = useMemo<SheetCols<LoadMatrixRow>>(() => ({
    centre: (r) => WORK_CENTRE_LABEL[r.centre],
    ...Object.fromEntries(days.map((d, i) => [`day:${d}`, (r: LoadMatrixRow) => r.cells[i]?.dueH ?? null])),
    short: (r) => (r.measured ? r.shortH : null),
  }), [days]);
  const sheet = useSheet(rows, cols);
  if (rows.length === 0) return <EmptyState compact icon={Info} title="No load to show" hint="The weekly plan has nothing left to make, or nothing is priced yet." />;
  return (
    <div className="space-y-2">
      <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs" aria-label="Cell states">
        {(["short", "tight", "ok", "unmeasured"] as const).map((s) => (
          <li key={s} className="inline-flex items-center gap-1.5"><span className={`inline-block w-3 h-3 rounded-sm border ${LOAD_CELL[s]}`} aria-hidden />{LOAD_STATE_LABEL[s]}</li>
        ))}
        <li className="explain text-muted">due h / can work h a day · state of the running totals</li>
      </ul>
      <TableFrame className="!max-h-[22rem]" sheet={sheet}>
        <table className="w-full text-sm">
          <thead>
            <tr>
              <Th label="Centre" col="centre" />
              {days.map((d) => <Th key={d} label={formatDayShort(d)} full={`Due ${formatDate(d)}`} num className="text-right" col={`day:${d}`} />)}
              <Th label="Short at end" num className="text-right" col="short" />
            </tr>
          </thead>
          <tbody>
            {sheet.rows.map((r) => (
              <tr key={r.centre}>
                <td className="px-2 whitespace-nowrap">
                  <a {...open(`tr-load:${r.centre}`)} className="font-semibold hover:underline">{WORK_CENTRE_LABEL[r.centre]}</a>
                </td>
                {r.cells.map((c) => {
                  const said = `${WORK_CENTRE_LABEL[r.centre]} ${formatDate(c.dayISO)}: ${fmt(c.dueH, 1)} h due${c.capacityH === null ? ", capacity not measured" : `, can work ${fmt(c.capacityH, 1)} h a day; owed so far ${fmt(c.owedCum, 1)} h of ${fmt(c.canCum ?? 0, 1)} h`} — ${LOAD_STATE_LABEL[c.state]}`;
                  return (
                    <td key={c.dayISO} className={`px-1.5 text-right tabnum whitespace-nowrap ${LOAD_CELL[c.state]}`} title={said} aria-label={said}>
                      {c.state === "short" && <span aria-hidden>▲ </span>}
                      {c.dueH > 0 ? fmt(c.dueH, 1) : "·"}
                      {/* the muted ink falls under 4.5:1 on a status fill — a filled cell keeps its own ink */}
                      <span className={`font-normal ${c.state === "short" || c.state === "tight" ? "" : "text-muted"}`}>/{c.capacityH === null ? "—" : fmt(c.capacityH, 0)}</span>
                    </td>
                  );
                })}
                <td className={`px-2 text-right tabnum font-bold ${r.shortH > 0 ? "text-bad-fg" : ""}`}>{!r.measured ? "—" : r.shortH > 0 ? `${fmt(r.shortH, 1)} h` : "0"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableFrame>
    </div>
  );
}

// ---------------------------------------------------------------- at risk

const RISK_TONE: Record<RiskStatus, BadgeTone> = { late: "danger", urgent: "danger", "at-risk": "warning", short: "warning", "on-hold": "neutral" };

export function RiskBadge({ status }: { status: RiskStatus }) {
  return <Badge tone={RISK_TONE[status]}>{RISK_LABEL[status]}</Badge>;
}

/** The plan's lines that are late or will be, each with the stage holding it,
 *  why, and where to act on it. */
/** Rows the table draws — the worst first; the rest are a filter (or the assistant) away. */
const AT_RISK_SHOWN = 100;

// the heads sort and filter like a spreadsheet's (components/SheetHead.tsx)
const AT_RISK_COLS: SheetCols<AtRiskRow> = {
  line: (r) => r.line,
  status: { get: (r) => r.status, text: (v) => (v ? RISK_LABEL[v as RiskStatus] ?? String(v) : "") },
  mo: (r) => r.mo,
  soi: (r) => r.soi,
  bom: (r) => r.bom,
  item: (r) => r.item,
  stageDue: { get: (r) => r.stageDueISO, text: (v) => (v ? formatDate(String(v)) : "") },
  required: (r) => r.required,
  done: (r) => r.done,
  remaining: (r) => r.remaining,
  stage: (r) => r.stage,
  hoursLeft: { get: (r) => r.hoursLeft, text: (v) => (v === null || v === undefined ? "not priced" : fmt(Number(v), 1)) },
  reason: (r) => r.reason,
};

export function AtRiskTable({ rows: all, empty }: { rows: readonly AtRiskRow[]; empty: { title: string; hint: string } }) {
  const rows = useMemo(() => all.slice(0, AT_RISK_SHOWN), [all]);
  const sheet = useSheet(rows, AT_RISK_COLS);
  if (all.length === 0) return <EmptyState compact icon={CheckCircle2} title={empty.title} hint={empty.hint} />;
  return (
    <>
    {all.length > rows.length && <p className="text-xs text-muted mb-2">The worst {rows.length} of {all.length} — narrow them with the filters, or ask the assistant for all of them.</p>}
    <TableFrame className="!max-h-[30rem]" sheet={sheet}>
      <table className="w-full text-sm">
        <thead>
          <tr>
            <Th label="Line" col="line" /><Th label="Status" col="status" /><Th label="MO" col="mo" /><Th label="SOI" col="soi" /><Th label="BOM" col="bom" /><Th label="Item" col="item" /><Th label="Stage due" col="stageDue" />
            <Th label="Required" num className="text-right" col="required" /><Th label="Done" num className="text-right" col="done" /><Th label="Left" num className="text-right" col="remaining" />
            <Th label="Held at" col="stage" /><Th label="Std-h left" num className="text-right" col="hoursLeft" /><Th label="Why" col="reason" /><Th label="Open" />
          </tr>
        </thead>
        <tbody>
          {sheet.rows.map((r, i) => (
            <tr key={`${r.line}-${r.mo}-${r.bom}-${r.item}-${r.stageDueISO}-${i}`}>
              <td className="px-2"><span className="pill pill-muted">{r.line}</span></td>
              <td className="px-2"><RiskBadge status={r.status} /></td>
              <td className="px-2 whitespace-nowrap max-w-[12rem] truncate" title={r.mo}>{r.mo || "—"}</td>
              <td className="px-2 whitespace-nowrap">{r.soi ?? "—"}</td>
              <td className="px-2 whitespace-nowrap font-semibold">{r.bom}</td>
              <td className="px-2">{r.item}</td>
              <td className="px-2 tabnum whitespace-nowrap" title={r.stageDueISO ? undefined : "The panels' plan carries no delivery date"}>{r.stageDueISO ? formatDate(r.stageDueISO) : "—"}</td>
              <td className="px-2 text-right tabnum">{fmt(r.required)}</td>
              <td className="px-2 text-right tabnum">{fmt(r.done)}</td>
              <td className="px-2 text-right tabnum font-bold">{fmt(r.remaining)}</td>
              <td className="px-2 whitespace-nowrap">{r.stage ?? "—"}</td>
              <td className="px-2 text-right tabnum whitespace-nowrap" title={r.hoursLeft === null ? "No standard hours for the order's class" : undefined}>{r.hoursLeft === null ? "not priced" : fmt(r.hoursLeft, 1)}</td>
              <td className="px-2 min-w-[14rem]">{r.reason}</td>
              <td className="px-2 whitespace-nowrap">
                <Link href={r.href} className="text-brand-ink font-semibold hover:underline" aria-label={`Plan Tracker — ${r.line === "LV" ? r.mo : r.bom}`}>Plan Tracker</Link>
                {r.worklist && <> · <Link href={r.worklist} className="text-brand-ink font-semibold hover:underline">Worklist</Link></>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableFrame>
    </>
  );
}

// ---------------------------------------------------------------- the rows behind a figure

export interface DetailColumn { label: string; num?: boolean }

/** Columns as labels, a number column as [label, true]. */
export const cols = (...labels: (string | [string, true])[]): DetailColumn[] => labels.map((l) => (typeof l === "string" ? { label: l } : { label: l[0], num: true }));

const noSubscribe = () => () => {};

/** What a popup's cell is worth to its head: a figure as written ("1,234.5"
 *  in a number column), else its words; a drawn cell counts as blank. */
function detailCell(cell: ReactNode, num: boolean | undefined): CellValue {
  if (typeof cell === "number") return cell;
  if (typeof cell !== "string") return "";
  if (!num) return cell;
  const n = Number(cell.replace(/[,\s%]/g, "").replace(/^\+/, ""));
  return cell.trim() !== "" && Number.isFinite(n) ? n : cell;
}

/** The popup a figure opens (?detail=): its rows, and the total they add up
 *  to — the figure itself. Closing it goes back to the page as it was. */
export function DetailModal({ title, sub, columns, rows, total, empty = "Nothing behind this figure." }: {
  title: string;
  sub?: ReactNode;
  columns: readonly DetailColumn[];
  rows: readonly ReactNode[][];
  total?: readonly ReactNode[];
  empty?: string;
}) {
  const { close } = useDetail();
  // every column's head sorts and filters the rows, read from the cells as written
  const cols = useMemo<SheetCols<readonly ReactNode[]>>(
    () => Object.fromEntries(columns.map((c, j) => [`c${j}`, (r: readonly ReactNode[]) => detailCell(r[j], c.num)])),
    [columns],
  );
  const sheet = useSheet(rows, cols);
  // a popup lives in the browser: an address opened with ?detail= renders the page first, then the popup
  const client = useSyncExternalStore(noSubscribe, () => true, () => false);
  if (!client) return null;
  return (
    <Modal icon={Layers} tone="brand" title={title} sub={sub} onClose={close} width="max-w-5xl" focusField={false}>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">{empty}</p>
      ) : (
        <TableFrame sheet={sheet}>
          <table className="w-full text-sm">
            <thead><tr>{columns.map((c, j) => <Th key={c.label} label={c.label} num={c.num} className={c.num ? "text-right" : ""} col={c.label ? `c${j}` : undefined} />)}</tr></thead>
            <tbody>
              {sheet.rows.map((r, i) => (
                <tr key={i}>{r.map((cell, j) => <td key={j} className={`px-2 ${columns[j]?.num ? "text-right tabnum" : ""}`}>{cell}</td>)}</tr>
              ))}
            </tbody>
            {total && (
              <tfoot>
                <tr>{total.map((cell, j) => <td key={j} className={`px-2 ${columns[j]?.num ? "text-right tabnum" : ""}`}>{cell}</td>)}</tr>
              </tfoot>
            )}
          </table>
        </TableFrame>
      )}
    </Modal>
  );
}

/** One department's month in people, as the people popups list it. */
export interface PeopleRow { key: string; line?: string; label: string; requiredH: number; doneH: number; leftH: number; neededNow: number | null; present: number | null; gap: number | null }

/** The people behind a "People to add" figure — each department's hours and
 *  who it needs from today against who comes, the figure as the total. */
export function PeopleDetail({ title, sub, rows, toAdd }: { title: string; sub: ReactNode; rows: readonly PeopleRow[]; toAdd: number | null }) {
  const withLine = rows.some((r) => r.line);
  const dash = (v: number | null, f: (n: number) => string = (n) => fmt(n, 1)) => (v === null ? "—" : f(v));
  return (
    <DetailModal title={title} sub={sub}
      columns={cols(...(withLine ? ["Line"] : []), "Department", ["Plan h", true], ["Done h", true], ["Left h", true], ["Needed from today", true], ["Present", true], ["Gap", true])}
      rows={rows.map((r) => [...(withLine ? [r.line ?? ""] : []), r.label, fmt(r.requiredH, 1), fmt(r.doneH, 1), fmt(r.leftH, 1), dash(r.neededNow), dash(r.present), dash(r.gap, signed)])}
      total={[...(withLine ? [""] : []), "Short by half a person or more", "", "", "", "", "", toAdd === null ? "—" : `${toAdd} to add`]} />
  );
}
