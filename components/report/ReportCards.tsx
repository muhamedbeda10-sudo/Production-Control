import type { ParsedCell, ReportCard } from "@/lib/tracking/views";
import { ReportLink } from "./ReportLink";

/** The day + shift the report shows, and `v` the version of its data (TrackMeta.importedAt): a popup read before a
 *  record is not shown after it. */
export interface LinkCtx { day: string; shift: string; v: string }

/** A report screen for the day + shift shown, opened at rows `at` ("from-to") when given. */
export const reportHref = (view: string, ctx: LinkCtx, at?: string) =>
  `/report/${view}?${new URLSearchParams({ day: ctx.day, shift: ctx.shift, ...(at ? { at } : {}) })}`;
export const linkHref = (c: NonNullable<ParsedCell["link"]>, ctx: LinkCtx) => reportHref(c.view, ctx, `${c.from}-${c.to}`);
export const noteHref = (c: { view: string; gid: number; from: number }, ctx: LinkCtx) =>
  c.view === "sources" || c.view === "details" ? `/api/report/note?${new URLSearchParams({ day: ctx.day, shift: ctx.shift, gid: String(c.gid), k: String(c.from), v: ctx.v })}` : null;

function CellView({ c, ctx }: { c: ParsedCell; ctx: LinkCtx }) {
  if (!c.link) return <>{c.text}</>;
  return <ReportLink href={linkHref(c.link, ctx)} note={noteHref(c.link, ctx)}>{c.text}</ReportLink>;
}

/** A band over column groups: each name spans to the next one (the sheet centres it over its group). */
export function groupSpans(texts: string[]): { text: string; span: number }[] {
  const out: { text: string; span: number }[] = [];
  for (const t of texts) {
    if (t || !out.length) out.push({ text: t, span: 1 });
    else out[out.length - 1].span++;
  }
  return out;
}

/** One card: its title band, then its rows as one table (a row's kind gives its look). */
export function ReportCardView({ card, ctx, hit }: { card: ReportCard; ctx: LinkCtx; hit?: { from: number; to: number } | null }) {
  const width = Math.max(card.width, 1);
  const title = card.title?.filter((c) => c.text) ?? [];
  const inHit = (i: number) => !!hit && i >= hit.from && i <= hit.to;
  const hitCard = !!hit && card.rows.some((r) => inHit(r.i));
  const firstHit = hit ? card.rows.find((r) => inHit(r.i))?.i : undefined;
  return (
    <section className={`rp-card ${hitCard ? "rp-hit-card" : ""}`} id={hitCard && card.title ? "rp-hit" : undefined}>
      {title.length > 0 && (
        <h2 className="rp-card-title">
          <span>{title[0].text}</span>
          {title.slice(1).map((c, k) => <span key={k} className="rp-shown"><CellView c={c} ctx={ctx} /></span>)}
        </h2>
      )}
      {card.rows.length > 0 && (
        <div className="rp-scroll">
          <table className="rp-t">
            <tbody>
              {card.rows.map((r) => {
                const full = r.kind === "how" || r.kind === "note" || r.kind === "sub";
                return (
                  <tr key={r.i} className={`k-${r.kind} ${inHit(r.i) ? "rp-hit" : ""}`} id={!card.title && r.i === firstHit ? "rp-hit" : undefined}>
                    {full ? (
                      <td colSpan={width}>{r.cells.map((c) => c.text).filter(Boolean).join("  ·  ")}</td>
                    ) : r.kind === "group" ? (
                      groupSpans(Array.from({ length: width }, (_, k) => r.cells[k]?.text ?? "")).map((g, k) => <td key={k} colSpan={g.span}>{g.text}</td>)
                    ) : (
                      Array.from({ length: width }, (_, k) => {
                        const c = r.cells[k] ?? { text: "", num: false, link: null };
                        const cls = [c.num ? "rp-num" : "", c.text.length > 42 ? "rp-wrap" : ""].filter(Boolean).join(" ");
                        return <td key={k} className={cls || undefined}><CellView c={c} ctx={ctx} /></td>;
                      })
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
