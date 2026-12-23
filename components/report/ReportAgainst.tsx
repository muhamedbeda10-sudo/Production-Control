import Link from "next/link";
import { formatNumber } from "@/lib/domain/format";
import { barsOf, metOf } from "@/lib/domain/reports/against";
import type { TableView } from "@/lib/domain/reports/run";
import { TableEmpty } from "@/components/DataTable";

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** A report's table drawn as actual against plan (ADR 0132): the sentence its rows say, then a row each: its name, the
 *  actual of its plan, the difference with its side, a solid bar in the plan's outline. Drawn with the library's own
 *  classes (hadi-ui `Against`); every figure and link is the runner's. */
export function ReportAgainst({ view }: { view: TableView }) {
  const a = view.against!;
  const rows = view.rows.map((r) => ({ name: r.cells[0], actual: r.cells[a.actual], plan: r.cells[a.plan] }));
  if (!rows.length) return <TableEmpty title={view.empty} />;
  const judged = rows.map((r) => ({ label: r.name.t, actual: num(r.actual.v), plan: num(r.plan.v) }));
  const bars = barsOf(judged), title = a.finding || view.title || `Actual against ${a.word}`;
  return (
    <figure className="hd-against report-against" id={view.id} aria-label={title}>
      <figcaption>
        <strong>{title}</strong>
        <ul className="hd-legend"><li><i data-hue="ink" aria-hidden />Actual</li><li><i data-hue="plan" aria-hidden />{cap(a.word)}</li></ul>
      </figcaption>
      <ul className="hd-against-rows">
        {rows.map((r, i) => {
          const { actual, plan } = judged[i], met = metOf(judged[i], a.better), gap = actual === null || plan === null ? null : Math.round((actual - plan) * 100) / 100, href = r.actual.h ?? r.name.h;
          return (
            <li key={i}>
              <div className="hd-against-words">
                <span className="hd-against-name">{href ? <Link prefetch={false} href={href}>{r.name.t}</Link> : r.name.t}</span>
                <span className="tabnum"><b>{actual === null ? "—" : r.actual.t}</b> <span className="hd-muted">{plan === null ? `no ${a.word}` : `of ${r.plan.t}`}</span></span>
                <b className="hd-against-gap tabnum" data-tone={met === null || gap === 0 ? undefined : met ? "success" : "danger"}>{gap === null ? "" : `${gap > 0 ? "+" : gap < 0 ? "−" : ""}${formatNumber(Math.abs(gap), Number.isInteger(gap) ? 0 : 2)}`}</b>
              </div>
              <div className="hd-against-bar" aria-hidden>
                {bars[i].plan > 0 && <i data-hue="plan" style={{ inlineSize: `${bars[i].plan * 100}%` }} />}
                {(bars[i].actual ?? 0) > 0 && <i data-hue="ink" data-over={bars[i].over || undefined} style={{ inlineSize: `${bars[i].actual! * 100}%` }} />}
              </div>
              {r.name.s && <div className="text-fine text-muted tabnum">{r.name.s}</div>}
            </li>
          );
        })}
      </ul>
    </figure>
  );
}
