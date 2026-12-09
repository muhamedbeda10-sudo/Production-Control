import type { Cell } from "@/lib/tracking/engine";
import type { PlanTable } from "@/lib/tracking/plans";
import { VIEW, parseCell, viewCards } from "@/lib/tracking/views";
import { ReportCardView, linkHref, type LinkCtx } from "./ReportCards";
import { ReportLink } from "./ReportLink";

// A plan tab of the sheet (TX / MB / LV Plan): every order on one row, the done cells shaded against the plan qty
// (all done, part done, none), each linked to the MO's Details page with the MO's card as its popup.

const LINE_NAME = { TX: "Transformers", MB: "Meter boxes", LV: "LV panels (USS / PSS)" } as const;
const LINE_COLOR = { TX: "var(--rp-tx)", MB: "var(--rp-mb)", LV: "var(--rp-lv)" } as const;
const STATUS_TONE: Record<string, string> = { Finished: "var(--ok-bg)", Completed: "var(--ok-bg)", Delayed: "var(--bad-bg)", "In Progress": "var(--info-bg)" };

const num = (v: Cell | undefined) => {
  const p = parseCell(v);
  const n = Number(p.text.replace(/,/g, ""));
  return p.text !== "" && Number.isFinite(n) ? n : null;
};

/** The band over the columns: each name spans to the next one. */
function bands(groups: Cell[]): { text: string; span: number }[] {
  const out: { text: string; span: number }[] = [];
  groups.forEach((g) => {
    const t = String(g ?? "");
    if (t || !out.length) out.push({ text: t, span: 1 }); else out[out.length - 1].span++;
  });
  return out;
}

export function PlanView({ t, ctx }: { t: PlanTable; ctx: LinkCtx }) {
  const color = LINE_COLOR[t.line];
  const [planned, done, left, ach] = t.sumTot;
  const shade = (c: number, v: Cell, qty: number | null) => {
    if (c < t.doneFrom || c > t.doneTo) return undefined;
    const n = num(v);
    if (n === null || qty === null || qty <= 0) return undefined;
    return n >= qty ? "var(--ok-bg)" : n > 0 ? "var(--warn-bg)" : undefined;
  };
  return (
    <div className="rp-cards">
      <section className="rp-line" style={{ "--rp-c": color } as React.CSSProperties}>
        <div className="rp-line-name">{LINE_NAME[t.line]}  ·  {t.rows.length} orders</div>
        <div className="rp-tiles">
          {[["Planned", planned], ["Done", done], ["Remaining", left], ["Achievement", ach]].map(([l, v]) => (
            <div key={String(l)} className="rp-tile"><div className="rp-tile-l">{String(l)}</div><div className="rp-tile-v">{parseCell(v as Cell).text || "—"}</div></div>
          ))}
        </div>
      </section>
      <section className="rp-card">
        <div className="rp-scroll rp-plan">
          <table className="rp-t">
            <thead>
              <tr className="k-group">{bands(t.groups).map((b, k) => <td key={k} colSpan={b.span}>{b.text}</td>)}</tr>
              <tr className="k-head">{t.heads.map((h, k) => <td key={k} style={{ whiteSpace: "pre-line" }}>{String(h ?? "")}</td>)}</tr>
            </thead>
            <tbody>
              {t.rows.map((r, i) => {
                const qty = num(r[t.qty]);
                return (
                  <tr key={i} className={i % 2 ? "k-alt" : "k-row"}>
                    {r.map((v, c) => {
                      const p = parseCell(v);
                      const bg = c === 1 && t.line === "TX" ? STATUS_TONE[p.text] : shade(c, v, qty);
                      const cls = [p.num ? "rp-num" : "", p.text.length > 42 ? "rp-wrap" : ""].filter(Boolean).join(" ") || undefined;
                      return (
                        <td key={c} className={cls} style={bg ? { background: bg } : undefined}>
                          {p.link ? <ReportLink href={linkHref(p.link, ctx)} note={`/api/report/note?${new URLSearchParams({ day: ctx.day, shift: ctx.shift, gid: String(p.link.gid), k: String(p.link.from) })}`}>{p.text}</ReportLink> : p.text}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
              {t.total && <tr className="k-total">{t.total.map((v, c) => <td key={c} className={parseCell(v).num ? "rp-num" : undefined}>{parseCell(v).text}</td>)}</tr>}
            </tbody>
          </table>
        </div>
      </section>
      {t.sub && viewCards({ ...VIEW.details, cols: 11, kinds: { T: "section", M: "mo", H: "head", R: "row", E: "blank" } }, t.sub).map((c, k) => <ReportCardView key={k} card={c} ctx={ctx} />)}
    </div>
  );
}
