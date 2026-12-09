import { notFound } from "next/navigation";
import Link from "next/link";
import { getCurrentUser, guardTab, hasPerm } from "@/lib/server/auth";
import { reportFor } from "@/lib/server/tracking";
import { SHIFTS, VIEW, dayLabel, detailsIndex, isViewId, isoOf, parseAt, searchViews, viewCards, viewRows, type ViewDef } from "@/lib/tracking/views";
import type { Grid, TrackInputs, TrackOutput } from "@/lib/tracking/engine";
import { PageHead } from "@/components/ui";
import { ReportBar } from "@/components/report/ReportBar";
import { ReportCardView, reportHref, type LinkCtx } from "@/components/report/ReportCards";
import { ReportDashboard } from "@/components/report/ReportDashboard";
import { ScrollToHit } from "@/components/report/ReportLink";
import { PlanView } from "@/components/report/PlanView";
import { planTable, type PlanLine } from "@/lib/tracking/plans";
import { INTAKE_PERM } from "@/lib/tracking/intake";
import { ReportIntake } from "@/components/report/ReportIntake";
import { ReportExcelButton } from "@/components/report/ReportExcelButton";
import { AI_IMPORTS_OFF, aiImportsOn } from "@/lib/server/aiImports";
import { apiKeyOf } from "@/lib/server/ai/access";
import { factoryDayISO } from "@/lib/domain/dates";
import { formatDateTime } from "@/lib/domain/format";

// The production report (app cutover from the planning sheet, Beda 09-12 'same concept, nicer design'): each view is a
// tab of the sheet's report, computed by its engine (lib/tracking/engine.js) on the inputs in force, for the day and
// shift in the address. A number links to the block it is made of (?at= the block's rows) and shows its popup.

export const dynamic = "force-dynamic";

type Search = { day?: string; shift?: string; at?: string; q?: string };

export async function generateMetadata({ params }: { params: Promise<{ view: string }> }) {
  const { view } = await params;
  return { title: `${isViewId(view) ? VIEW[view].full : "Production report"} — ATC` };
}

export default async function ReportPage({ params, searchParams }: { params: Promise<{ view: string }>; searchParams: Promise<Search> }) {
  const { view } = await params;
  if (!isViewId(view)) notFound();
  await guardTab("/report");
  const sp = await searchParams;
  const def = VIEW[view];
  const rep = await reportFor(sp.day, sp.shift);
  if (!rep) {
    return (
      <div className="rp space-y-3">
        <PageHead title={def.full} />
        <div className="rp-card rp-empty">No production data yet: the sheet&apos;s last state could not be loaded (see the server log).</div>
      </div>
    );
  }
  const day = rep.rd !== null ? isoOf(rep.rd) : "";
  const ctx: LinkCtx = { day, shift: rep.shift.id, v: String(rep.importedAt.getTime()) };
  const days = rep.days.map((d) => ({ iso: isoOf(d), label: dayLabel(d) }));
  if (rep.rd !== null && !rep.days.includes(rep.rd)) days.unshift({ iso: day, label: dayLabel(rep.rd) });
  // Delayed MOs carries Paper gaps' two lists (D208), which only a whole-day run has: a one-shift pick takes them from one
  const whole = view === "delayed" && rep.out.gaps?.off ? await reportFor(day, SHIFTS[0].id) : null;
  const out: TrackOutput = whole ? { ...rep.out, gaps: whole.out.gaps } : rep.out;
  const { top } = viewRows(out, view, rep.inp);
  const user = await getCurrentUser();
  const mayRecord = !!user && hasPerm(user, INTAKE_PERM);
  const aiOn = aiImportsOn() && !!apiKeyOf();
  const aiOff = !aiImportsOn() ? AI_IMPORTS_OFF : "There is no Claude API key: set ANTHROPIC_API_KEY and restart the app.";

  return (
    <div className="rp space-y-3">
      <PageHead title={def.full} sub={def.about} actions={
        <div className="flex flex-wrap items-center gap-2">
          <span className="rp-top" title="When the report's data last changed (taken from the sheet, or recorded here)">Updated {formatDateTime(rep.importedAt)}</span>
          {view === "dashboard" && <ReportExcelButton day={day} />}
          {mayRecord && <ReportIntake enabled={aiOn} offReason={aiOff} todayISO={factoryDayISO(new Date())} />}
        </div>
      }>
        <ReportBar days={days} day={day} shift={rep.shift.id} shifts={SHIFTS} wholeDay={def.wholeDay} />
      </PageHead>
      {top && <p className="rp-top">{top}</p>}
      <ViewBody def={def} out={out} inp={rep.inp} ctx={ctx} sp={sp} />
    </div>
  );
}

const PLAN_OF: Partial<Record<ViewDef["id"], PlanLine>> = { "tx-plan": "TX", "mb-plan": "MB", "lv-plan": "LV" };

function ViewBody({ def, out, inp, ctx, sp }: { def: ViewDef; out: TrackOutput; inp: TrackInputs; ctx: LinkCtx; sp: Search }) {
  if (def.id === "dashboard") return <ReportDashboard dash={out.dash} />;
  const plan = PLAN_OF[def.id];
  if (plan) return <PlanView t={planTable(inp, out, plan)} ctx={ctx} />;
  if (def.id === "search") return <SearchView out={out} ctx={ctx} q={sp.q ?? ""} />;
  const { rows } = viewRows(out, def.id, inp);
  const hit = parseAt(sp.at);

  if (def.id === "details") {
    // one MO's page when a link opened it, else the list of every MO
    if (hit) {
      const cards = viewCards(def, rows, { from: hit.from, to: hit.to });
      return (
        <div className="rp-cards">
          <p><Link className="rp-link" href={reportHref("details", ctx)}>‹ Every MO</Link></p>
          {cards.map((c, k) => <ReportCardView key={k} card={c} ctx={ctx} />)}
        </div>
      );
    }
    return <DetailsIndex rows={rows} ctx={ctx} />;
  }

  if (def.parts) {
    return (
      <div className="rp-split">
        {def.parts.map((part, k) => (
          <div key={k} className="rp-cards">{viewCards(def, rows, { part }).map((c, j) => <ReportCardView key={j} card={c} ctx={ctx} hit={hit} />)}</div>
        ))}
      </div>
    );
  }
  const cards = viewCards(def, rows);
  if (!cards.length) return <div className="rp-card rp-empty">Nothing on this day.</div>;
  return (
    <div className="rp-cards">
      {def.id === "mtr" ? <MtrTiles rows={rows} /> : null}
      {cards.filter((c) => !(def.id === "mtr" && c.rows.every((r) => r.kind === "kpiHead" || r.kind === "kpi"))).map((c, k) => <ReportCardView key={k} card={c} ctx={ctx} hit={hit} />)}
      {hit && <ScrollToHit />}
    </div>
  );
}

/** The MTR tab's top: pieces supplied in total and per component, as tiles. */
function MtrTiles({ rows }: { rows: Grid }) {
  const tiles: { l: string; v: string }[] = [];
  rows.forEach((r, i) => {
    if (r[0] !== "K1") return;
    const v = rows[i + 1];
    for (let c = 1; c < r.length; c++) if (r[c] !== "" && r[c] !== undefined) tiles.push({ l: String(r[c]), v: typeof v?.[c] === "number" ? (v[c] as number).toLocaleString("en-US") : String(v?.[c] ?? "") });
  });
  if (!tiles.length) return null;
  return (
    <section className="rp-card">
      <div className="rp-tiles">
        {tiles.map((t) => <div key={t.l} className="rp-tile"><div className="rp-tile-l">{t.l}</div><div className="rp-tile-v">{t.v}</div></div>)}
      </div>
    </section>
  );
}

function DetailsIndex({ rows, ctx }: { rows: Grid; ctx: LinkCtx }) {
  const list = detailsIndex(rows);
  const lines = [...new Set(list.map((m) => m.line))];
  return (
    <div className="rp-cards">
      {lines.map((line) => {
        const mos = list.filter((m) => m.line === line);
        return (
          <section key={line} className="rp-card">
            <h2 className="rp-card-title"><span>{line}</span><span className="rp-shown">{mos.length} MOs</span></h2>
            <div className="rp-scroll">
              <table className="rp-t">
                <tbody>
                  <tr className="k-head">{["MO", "SOI", "FG", "Plan month", "Plan qty", "Status", "Rating"].map((h) => <td key={h}>{h}</td>)}</tr>
                  {mos.map((m) => (
                    <tr key={m.from}>
                      <td><Link className="rp-link" href={reportHref("details", ctx, `${m.from}-${m.to}`)}>{m.mo}</Link></td>
                      <td>{m.soi}</td><td>{m.fg}</td><td>{m.month}</td><td className="rp-num">{m.qty}</td><td>{m.status}</td><td>{m.kva}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
    </div>
  );
}

function SearchView({ out, ctx, q }: { out: TrackOutput; ctx: LinkCtx; q: string }) {
  const groups = q.trim() ? searchViews(out, q.trim()) : [];
  const det = detailsIndex(out.det?.rows ?? []);
  const hrefOf = (view: string, i: number) => {
    // a Details row opens its MO's page; any other row its own place on its view
    const mo = view === "details" ? det.find((m) => i >= m.from && i <= m.to) : null;
    return reportHref(view, ctx, mo ? `${mo.from}-${mo.to}` : `${i}-${i}`);
  };
  return (
    <div className="rp-cards">
      <form className="rp-search" action="/report/search">
        <input type="hidden" name="day" value={ctx.day} />
        <input type="hidden" name="shift" value={ctx.shift} />
        <input name="q" defaultValue={q} placeholder="MO, SOI, FG, BoM, part, machine…" aria-label="Search the report" autoFocus />
        <button className="btn btn-primary" type="submit">Search</button>
      </form>
      {q.trim() && !groups.length && <div className="rp-card rp-empty">Nothing found for “{q}”.</div>}
      {groups.map((g) => (
        <section key={g.view} className="rp-card">
          <h2 className="rp-card-title"><span>{VIEW[g.view].full}</span><span className="rp-shown">{g.total} {g.total === 1 ? "row" : "rows"}{g.total > g.hits.length ? ` · first ${g.hits.length}` : ""}</span></h2>
          <div className="rp-scroll">
            <table className="rp-t">
              <tbody>
                {g.hits.map((h) => (
                  <tr key={h.i}><td className="rp-wrap"><Link className="rp-link" href={hrefOf(g.view, h.i)}>{h.text}</Link></td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}
