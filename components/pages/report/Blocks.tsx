"use client";

import dynamic from "next/dynamic";
import type { ComponentType, CSSProperties, ReactNode } from "react";
import { AlertTriangle, ClipboardList, Clock, Cog, Flame, PaintRoller, Scissors, ShieldCheck, Spline, Target, Truck, Users } from "lucide-react";
import { Badge, Empty, Figure, Figures, Fold, Link, SearchInput, Spark, Status } from "hadi-ui";
import { Meter } from "@/components/Meter";
import { useAddressWords } from "@/components/pages/useAddress";
import { LineSign, PartSign, partDrawing } from "@/components/pages/PartSign";
import type { BlockView, CardView, MeterView, NoteView, TileView } from "@/lib/domain/reports/run";
import type { TileIcon } from "@/lib/domain/reports/spec";
import { LazyChart, LazyTree } from "./LazyChart";
import { ReportTable } from "./ReportTable";
import { accentColor, hadiTone, lineColor, shareTone, toneStyle } from "./look";

const ReportTree = dynamic(() => import("./Tree").then((m) => m.ReportTree));

// A report section's blocks on screen (ADR 0107) with Hadi's parts (ADR 0134): display only, every word and link the
// runner's (lib/domain/reports/run.ts).

const ICON: Record<TileIcon, ComponentType<{ size?: number }>> = {
  Cutting: Scissors, Bending: Spline, Welding: Flame, Painting: PaintRoller,
  machines: Cog, stops: Clock, clock: Clock, people: Users, truck: Truck, alert: AlertTriangle, orders: ClipboardList, quality: ShieldCheck, target: Target,
};
const toned = (n: TileView["n"]) => { const t = hadiTone(n); return t === "neutral" ? undefined : t; };
const Go = ({ href, className, children, title }: { href?: string; className?: string; children: ReactNode; title?: string }) =>
  href ? <Link href={href} className={className}>{children}</Link> : <span className={className} title={title}>{children}</span>;

function Tile({ t }: { t: TileView }) {
  const Icon = t.icon ? ICON[t.icon] : null;
  const note = t.sub || t.alert || t.d || t.sp ? <span className="new-two">
    {t.sub && <span>{t.sub}</span>}
    {t.alert && <Status tone="danger">{t.alert}</Status>}
    {t.d && <span title={t.d.label}><b style={toneStyle(t.d.n)}>{t.d.way > 0 ? "▲" : t.d.way < 0 ? "▼" : "•"} {t.d.t}</b> {t.d.label}</span>}
    {t.sp && <Spark values={t.sp.v} label={`${t.label}, its last ${t.sp.v.length} points`} />}
  </span> : undefined;
  return <Figure value={t.t} tone={toned(t.n)} {...(t.h ? { href: t.h } : {})} note={note} {...(t.hint ? { how: { counts: t.hint } } : {})}
    label={<span className="new-tile-name">{t.accent && <i className="viz-key" style={{ background: accentColor(t.accent) }} aria-hidden />}{Icon && <Icon size={15} aria-hidden />}{t.label}</span>} />;
}

function Card({ c }: { c: CardView }) {
  const drawn = partDrawing(c.title);
  return (
    <article className="new-card" aria-label={c.title}>
      <header><Go href={c.h}><b>{c.line && <i className="viz-key" style={{ background: lineColor(c.line) }} aria-hidden />} {c.title}</b></Go>{drawn && <PartSign of={drawn} size={26} />}{c.badge && <Go href={c.badge.h} title={c.badge.hint}><Badge tone={hadiTone(c.badge.n)}>{c.badge.t}</Badge></Go>}</header>
      {c.sub && <p className="hd-muted">{c.sub}</p>}
      {c.stats.length > 0 && <dl>{c.stats.map((s) => <div key={s.label} title={s.hint}><dt>{s.label}</dt><dd style={toneStyle(s.n)}><Go href={s.h}>{s.t}</Go></dd></div>)}</dl>}
      {c.meters.map((m) => <div key={m.label} title={m.hint}><p className="viz-line"><Go href={m.h}>{m.label}</Go><b>{m.t}</b></p><Meter value={m.v ?? 0} color={lineColor(c.line)} /></div>)}
      {c.notes.map((n) => <p key={n} className="hd-muted">{n}</p>)}
      {c.links.length > 0 && <p className="viz-line">{c.links.map((l) => <Link key={l.t} href={l.h}>{l.t}</Link>)}</p>}
    </article>
  );
}

const Finding = ({ n }: { n: NoteView }) => <li><Status tone={hadiTone(n.n)}><span>{n.b && <span className="hd-sr">{n.b}: </span>}{n.lead && <b>{n.lead}: </b>}{n.h ? <Link href={n.h}>{n.t}</Link> : n.t}</span></Status></li>;

/** The day's checks: a count per level on top, one line per finding, the first `shown` of them in view. */
function Findings({ items, empty, shown }: { items: NoteView[]; empty: string; shown: number }) {
  if (!items.length) return empty ? <Status tone="success">{empty}</Status> : null;
  const levels = new Map<string, { n: NoteView["n"]; count: number }>();
  for (const n of items) if (n.b) levels.set(n.b, { n: n.n, count: (levels.get(n.b)?.count ?? 0) + 1 });
  const rest = items.slice(shown);
  return (
    <div className="new-findings">
      {levels.size > 0 && <p className="viz-row">{[...levels].map(([b, l]) => <Badge key={b} tone={hadiTone(l.n)}>{b} · {l.count}</Badge>)}</p>}
      <ul>{items.slice(0, shown).map((n, i) => <Finding key={i} n={n} />)}</ul>
      {rest.length > 0 && <Fold title={`${rest.length} more`}><ul>{rest.map((n, i) => <Finding key={i} n={n} />)}</ul></Fold>}
    </div>
  );
}

/** A report's one search (#900): its words in the address, which every table of the report with search fields reads. */
function ReportSearch({ param, title }: { param: string; title?: string }) {
  const [word, setWord] = useAddressWords(), words = title ?? "Search an MO, SOI, FG, BoM, part or machine";
  return <SearchInput className="new-report-search" label={words} placeholder={words} value={word(param)} onChange={(v) => setWord({ [param]: v })} />;
}

/** Shares standing side by side, a card for each line, each filling up to its target (#1343). */
function Standing({ items }: { items: MeterView[] }) {
  const cards = [...new Set(items.map((m) => m.each!))];
  return <div className="up-cards">{cards.map((c) => {
    const own = items.filter((m) => m.each === c), line = own[0].line;
    return (
      <article key={c} className="up-card" style={{ "--accent": lineColor(line) } as CSSProperties} aria-label={c}>
        <h3>{line && <LineSign line={line} />}{c}</h3>
        <div>{own.map((m) => <span key={m.label} data-share={shareTone(m.v)}><Go href={m.h}><b>{m.v === null ? "–" : m.t}</b></Go><i aria-hidden><u style={{ blockSize: `${Math.min(1, m.v ?? 0) * 100}%` }} /></i><small>{m.label}</small></span>)}</div>
      </article>);
  })}</div>;
}

export function Block({ v, day, canNote, when }: { v: BlockView; day: string; canNote: boolean; when: { from: string; to: string } }) {
  switch (v.kind) {
    case "tiles": return <div className="new-figs"><Figures>{v.items.map((t, i) => <Tile key={i} t={t} />)}</Figures></div>;
    case "cards": return <div className="new-cards">{v.cards.map((c, i) => <Card key={i} c={c} />)}</div>;
    case "meters": return v.items[0]?.each ? <Standing items={v.items} /> : <div className="new-meters">{v.items.map((m, i) => (
      <div key={i}>
        <p className="viz-line"><Go href={m.h}><b>{m.label}</b></Go><span>{m.text?.includes(m.t) ? <b style={toneStyle(m.n)}>{m.text}</b> : <>{m.text} <b style={toneStyle(m.n)}>{m.t}</b></>}</span></p>
        <Meter value={m.v ?? 0} mark={m.v !== null && m.v > 1 ? 1 / m.v : 1} color={lineColor(m.line)} />
        {m.sub && <p className="hd-muted">{m.sub}</p>}
      </div>))}</div>;
    case "notes": return <Findings items={v.items} empty={v.empty} shown={v.shown} />;
    case "text": return <p className="new-words" dir="auto">{v.t}</p>;
    case "table": return <ReportTable view={v} day={day} canNote={canNote} when={when} />;
    case "tree": return <LazyTree view={v} />;
    case "search": return <ReportSearch param={v.param} title={v.title} />;
    case "chart": return v.charts.length ? <>{v.charts.map((c, i) => <div key={i} id={i ? undefined : v.id}><LazyChart chart={c} colors={v.colors} /></div>)}</> : <Empty title={v.empty} />;
    case "drawing": return null; // the Excel file's own
  }
}
