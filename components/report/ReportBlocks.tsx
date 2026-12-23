import Link from "next/link";
import type { ComponentType, CSSProperties, ReactNode } from "react";
import { AlertTriangle, ArrowDownRight, ArrowUpRight, CheckCircle2, ChevronRight, ClipboardList, Clock, Cog, Info, Minus, ShieldCheck, Target, Truck, Users, XCircle } from "lucide-react";
import { Badge, type BadgeTone } from "@/components/Badge";
import { Kpi, KpiStrip } from "@/components/primitives";
import { Meter } from "@/components/Meter";
import { LINE_ICON, STAGE_ICON } from "@/components/icons";
import { ReportChart } from "@/components/LazyCharts";
import { TableEmpty } from "@/components/DataTable";
import { isProductLine } from "@/lib/domain/lines";
import type { BlockView, CardView, CellTone, NoteView, TileView } from "@/lib/domain/reports/run";
import type { TileIcon } from "@/lib/domain/reports/spec";
import { accentColor, lineColor, lineInk, toneClass } from "./ReportCell";
import { ReportAgainst } from "./ReportAgainst";
import { ReportTable } from "./ReportTable";
import { ReportTree } from "./ReportTree";
import { ReportSearch } from "./ReportSearch";

// A report section's blocks on screen (ADR 0107): display only, every word and link the runner's
// (lib/domain/reports/run.ts). The look is the Dashboard's (globals.css dash-*), so a report reads as the app does.

const ICON: Record<TileIcon, ComponentType<{ size?: number; className?: string }>> = {
  Cutting: STAGE_ICON.Cut, Bending: STAGE_ICON.Bending, Welding: STAGE_ICON.Welding, Painting: STAGE_ICON.Painting,
  machines: Cog, stops: Clock, clock: Clock, people: Users, truck: Truck, alert: AlertTriangle, orders: ClipboardList, quality: ShieldCheck, target: Target,
};

const Go = ({ href, className, children, title, style }: { href?: string; className?: string; children: ReactNode; title?: string; style?: CSSProperties }) =>
  href ? <Link prefetch={false} href={href} className={className} title={title} style={style}>{children}</Link> : <div className={className} title={title} style={style}>{children}</div>;

/** A tile's small line (#832): its points scaled to their own range, the last one dotted; a day with nothing read is a gap. */
function Spark({ v, color }: { v: (number | null)[]; color?: string }) {
  const nums = v.filter((n): n is number => n !== null);
  if (nums.length < 2) return null;
  const lo = Math.min(...nums), hi = Math.max(...nums), W = 96, H = 22, step = W / (v.length - 1);
  const y = (n: number) => (hi === lo ? H / 2 : H - 2 - ((n - lo) / (hi - lo)) * (H - 4));
  const runs: string[] = [];
  let cur = "";
  v.forEach((n, i) => { if (n === null) { if (cur) runs.push(cur); cur = ""; } else cur += `${cur ? "L" : "M"}${Math.round(i * step * 10) / 10},${Math.round(y(n) * 10) / 10}`; });
  if (cur) runs.push(cur);
  const last = v.at(-1);
  return (
    <svg className="report-spark" width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden style={{ color }}>
      {runs.map((d, i) => <path key={i} d={d} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round" />)}
      {last !== null && last !== undefined && <circle cx={W} cy={y(last)} r={2.2} fill="currentColor" />}
    </svg>
  );
}

function Tile({ t }: { t: TileView }) {
  const Icon = t.icon ? ICON[t.icon] : null;
  return (
    <Go href={t.h} className="dash-tile" title={t.hint} style={t.accent ? { "--tile-accent": accentColor(t.accent) } as CSSProperties : undefined}>
      <Kpi label={<>{Icon && <span aria-hidden><Icon size={16} /></span>}{t.label}</>} value={<span className={toneClass(t.n)}>{t.t}</span>}>
        {t.sub && <div className="mt-1 text-label text-muted tabnum">{t.sub}</div>}
        {t.alert && <div className="mt-1 flex items-start gap-1 text-label font-semibold text-bad-fg">
          <AlertTriangle size={12} aria-hidden className="mt-px shrink-0" />{t.alert}
        </div>}
        {t.d && <div className={`report-delta ${toneClass(t.d.n) || "text-muted"}`} title={t.d.label}>
          {t.d.way > 0 ? <ArrowUpRight size={13} aria-hidden /> : t.d.way < 0 ? <ArrowDownRight size={13} aria-hidden /> : <Minus size={13} aria-hidden />}
          <span className="tabnum">{t.d.t}</span><span className="font-normal text-muted">{t.d.label}</span>
        </div>}
        {t.sp && <Spark v={t.sp.v} color={accentColor(t.sp.accent ?? "brand")} />}
      </Kpi>
    </Go>
  );
}

function Card({ c }: { c: CardView }) {
  const Icon = c.line && isProductLine(c.line) ? LINE_ICON[c.line] : null;
  const badge = c.badge && <Badge tone={(c.badge.n === "bad" ? "danger" : "neutral") as BadgeTone} icon={c.badge.n === "bad" ? <AlertTriangle size={12} /> : undefined} title={c.badge.hint}>{c.badge.t}</Badge>;
  return (
    <article className="dash-plan" aria-label={c.title}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Go href={c.h} className="flex items-center gap-2.5">
          {Icon && <span className="dash-icon" style={{ color: lineInk(c.line) }}><Icon size={18} aria-hidden /></span>}
          <div>
            <h3 className="text-read font-bold">{c.title}</h3>
            {c.sub && <p className="text-fine text-muted">{c.sub}</p>}
          </div>
        </Go>
        {badge && (c.badge?.h ? <Link prefetch={false} href={c.badge.h}>{badge}</Link> : badge)}
      </div>
      {c.stats.length > 0 && <div className="dash-counts">
        {c.stats.map((s) => <Go key={s.label} href={s.h} title={s.hint}>{s.label}<strong className={toneClass(s.n)}>{s.t}</strong></Go>)}
      </div>}
      {c.meters.length > 0 && <div className="grid grid-cols-2 gap-3 text-fine text-muted">
        {c.meters.map((m) => (
          <Go key={m.label} href={m.h} className="block" title={m.hint}>
            <span className="flex items-baseline justify-between mb-1.5">{m.label} <b className="text-md tabnum" style={{ color: lineInk(c.line) }}>{m.t}</b></span>
            <Meter value={m.v ?? 0} color={lineColor(c.line)} />
          </Go>
        ))}
      </div>}
      {c.notes.map((n) => <p key={n} className="text-fine text-muted tabnum">{n}</p>)}
      {c.links.length > 0 && <div className="flex justify-between gap-2 text-xs text-brand-ink font-semibold">
        {c.links.map((l) => <Link key={l.t} prefetch={false} href={l.h}>{l.t}</Link>)}
      </div>}
    </article>
  );
}

const NOTE_ICON: Partial<Record<CellTone, ComponentType<{ size?: number; className?: string }>>> = { bad: XCircle, warn: AlertTriangle, ok: CheckCircle2 };
const BADGE_TONE: Partial<Record<CellTone, BadgeTone>> = { bad: "danger", warn: "warning", ok: "success" };
function Finding({ n }: { n: NoteView }) {
  const Icon = NOTE_ICON[n.n] ?? Info;
  const body = (
    <>
      <Icon size={16} aria-hidden className={`shrink-0 mt-0.5 ${n.n === "bad" ? "text-bad-fg" : n.n === "warn" ? "text-warn-fg" : n.n === "ok" ? "text-ok-fg" : "text-muted"}`} />
      <span className="min-w-0 flex-1">
        {n.b && <span className="sr-only">{n.b}: </span>}
        {n.lead && <b className="font-semibold">{n.lead}</b>}
        {n.lead && <span className="text-muted"> · </span>}
        <span className="text-muted">{n.t}</span>
      </span>
      {n.h && <ChevronRight size={16} aria-hidden className="shrink-0 mt-0.5 text-muted" />}
    </>
  );
  return <li>{n.h ? <Link prefetch={false} href={n.h} className="report-finding">{body}</Link> : <div className="report-finding">{body}</div>}</li>;
}

/** A notes block (the day's checks): a count per level on top, one row per finding, the first `shown` of them shown. */
function Findings({ items, empty, shown }: { items: NoteView[]; empty: string; shown: number }) {
  if (!items.length) return empty ? <p className="report-findings report-finding text-ok-fg font-semibold"><CheckCircle2 size={16} aria-hidden className="shrink-0 mt-0.5" />{empty}</p> : null;
  const levels = new Map<string, { n: CellTone; count: number }>();
  for (const n of items) if (n.b) levels.set(n.b, { n: n.n, count: (levels.get(n.b)?.count ?? 0) + 1 });
  const rest = items.slice(shown);
  return (
    <div className="report-findings">
      {levels.size > 0 && <div className="report-findings-head">
        {[...levels].map(([b, l]) => <Badge key={b} tone={BADGE_TONE[l.n] ?? "neutral"} className="tabnum">{b} · {l.count}</Badge>)}
      </div>}
      <ul>{items.slice(0, shown).map((n, i) => <Finding key={i} n={n} />)}</ul>
      {rest.length > 0 && <details className="report-findings-more">
        <summary><span className="when-closed">Show {rest.length} more</span><span className="when-open">Show fewer</span></summary>
        <ul>{rest.map((n, i) => <Finding key={i} n={n} />)}</ul>
      </details>}
    </div>
  );
}

/** One block view: a table and a chart in their client parts, the rest drawn here. */
export function BlockBody({ v, day, canNote }: { v: BlockView; day: string; canNote: boolean }) {
  switch (v.kind) {
    case "tiles":
      // the tiles' count, for the strip's columns (a wrapper drawn as nothing)
      return <div className="contents" style={{ "--tiles": v.items.length } as CSSProperties}>
        <KpiStrip className={`dash-day ${v.style === "cards" ? "dash-day-cards" : ""}`}>{v.items.map((t, i) => <Tile key={i} t={t} />)}</KpiStrip>
      </div>;
    case "cards":
      return <div className="grid gap-3 md:grid-cols-3 col-span-full">{v.cards.map((c, i) => <Card key={i} c={c} />)}</div>;
    case "meters":
      return (
        <div className="dash-chart">
          {v.items.map((m, i) => (
            <Go key={i} href={m.h} className="dash-row block">
              <div className="flex items-baseline gap-2 text-sm">
                <span className="font-semibold" style={{ color: lineInk(m.line) }}>{m.label}</span>
                {m.text && <span className="ms-auto tabnum">{m.text}</span>}
                <span className={`tabnum font-bold ${toneClass(m.n)}`}>{m.t}</span>
              </div>
              <Meter value={m.v ?? 0} mark={m.v !== null && m.v > 1 ? 1 / m.v : 1} color={lineColor(m.line)} className="mt-1" />
              {m.sub && <div className="text-label text-muted tabnum mt-0.5">{m.sub}</div>}
            </Go>
          ))}
        </div>
      );
    case "notes":
      return <Findings items={v.items} empty={v.empty} shown={v.shown} />;
    case "text":
      return <p className="text-sm whitespace-pre-line" dir="auto">{v.t}</p>;
    case "table":
      return v.against ? <ReportAgainst view={v} /> : <ReportTable view={v} day={day} canNote={canNote} />;
    case "tree":
      return <ReportTree view={v} />;
    case "search":
      return <ReportSearch param={v.param} title={v.title} />;
    case "chart":
      return v.charts.length ? <>{v.charts.map((c, i) => <div key={i} className="min-w-0" id={i ? undefined : v.id}><ReportChart chart={c} colors={v.colors} /></div>)}</>
        : <TableEmpty title={v.empty} />;
  }
}
