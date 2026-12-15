import Link from "next/link";
import type { ComponentType, ReactNode } from "react";
import { AlertTriangle, ClipboardList, Clock, Cog, ShieldCheck, Target, Truck, Users } from "lucide-react";
import { Badge, type BadgeTone } from "@/components/Badge";
import { Kpi, KpiStrip } from "@/components/primitives";
import { Meter } from "@/components/Meter";
import { LINE_ICON, STAGE_ICON } from "@/components/icons";
import { ReportChart } from "@/components/LazyCharts";
import { TableEmpty } from "@/components/DataTable";
import { isProductLine } from "@/lib/domain/lines";
import type { BlockView, CardView, TileView } from "@/lib/domain/reports/run";
import type { TileIcon } from "@/lib/domain/reports/spec";
import { lineColor, lineInk, toneClass } from "./ReportCell";
import { ReportTable } from "./ReportTable";

// A report section's blocks on screen (ADR 0107): display only, every word and link the runner's
// (lib/domain/reports/run.ts). The look is the Dashboard's (globals.css dash-*), so a report reads as the app does.

const ICON: Record<TileIcon, ComponentType<{ size?: number; className?: string }>> = {
  Cutting: STAGE_ICON.Cut, Bending: STAGE_ICON.Bending, Welding: STAGE_ICON.Welding, Painting: STAGE_ICON.Painting,
  machines: Cog, stops: Clock, clock: Clock, people: Users, truck: Truck, alert: AlertTriangle, orders: ClipboardList, quality: ShieldCheck, target: Target,
};

const Go = ({ href, className, children, title }: { href?: string; className?: string; children: ReactNode; title?: string }) =>
  href ? <Link prefetch={false} href={href} className={className} title={title}>{children}</Link> : <div className={className} title={title}>{children}</div>;

function Tile({ t }: { t: TileView }) {
  const Icon = t.icon ? ICON[t.icon] : null;
  return (
    <Go href={t.h} className="dash-tile" title={t.hint}>
      <Kpi label={<>{Icon && <span aria-hidden><Icon size={16} /></span>}{t.label}</>} value={<span className={toneClass(t.n)}>{t.t}</span>}>
        {t.sub && <div className="mt-1 text-label text-muted tabnum">{t.sub}</div>}
        {t.alert && <div className="mt-1 flex items-start gap-1 text-label font-semibold text-bad-fg">
          <AlertTriangle size={12} aria-hidden className="mt-px shrink-0" />{t.alert}
        </div>}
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
          {Icon && <span className="dash-icon" style={{ color: lineInk(c.line) }}><Icon size={22} aria-hidden /></span>}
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

/** One block view: a table and a chart in their client parts, the rest drawn here. */
export function BlockBody({ v, day, canNote }: { v: BlockView; day: string; canNote: boolean }) {
  switch (v.kind) {
    case "tiles":
      return <KpiStrip className="dash-day">{v.items.map((t, i) => <Tile key={i} t={t} />)}</KpiStrip>;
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
      return v.items.length ? (
        <ul className="text-xs text-muted text-center space-y-0.5">
          {v.items.map((n, i) => <li key={i} className={toneClass(n.n)}>{n.h ? <Link prefetch={false} href={n.h} className="hover:underline">{n.t}</Link> : n.t}</li>)}
        </ul>
      ) : v.empty ? <p className="text-xs text-muted">{v.empty}</p> : null;
    case "text":
      return <p className="text-sm whitespace-pre-line" dir="auto">{v.t}</p>;
    case "table":
      return <ReportTable view={v} day={day} canNote={canNote} />;
    case "chart":
      return v.charts.length ? <>{v.charts.map((c, i) => <div key={i} className="min-w-0" id={i ? undefined : v.id}><ReportChart chart={c} /></div>)}</>
        : <TableEmpty framed title={v.empty} />;
  }
}
