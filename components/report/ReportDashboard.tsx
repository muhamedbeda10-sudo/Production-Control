import type { Cell, Grid } from "@/lib/tracking/engine";
import { numText } from "@/lib/tracking/views";
import { LINE_LOOK, type PlanLine } from "@/lib/tracking/plans";

// The Dashboard tab (Engine.gs buildDash): its blocks sit at the sheet's rows and columns; each is drawn here as the
// app draws figures. The column names the sheet keeps on the tab itself (format-scripts/build_dash.py, dash_compact.py)
// are written here.

type Block = [number, number, Grid];
// the lines in the Dashboard's order (TX, LV, MB): their plan blocks start at rows 5, 9, 13
const DASH_LINES: PlanLine[] = ["TX", "LV", "MB"];
const LINES = DASH_LINES.map((l, k) => ({ row: 5 + 4 * k, name: LINE_LOOK[l].name, c: LINE_LOOK[l].color }));
const LINE_COLOR: Record<string, string> = Object.fromEntries(LINES.map((l) => [l.name, l.c]));
const STAGES = ["Cutting", "Bending", "Welding", "Painting", "Delivery"];
// the cells of each stage in a 'done per stage' row: the % and the 'units / planned' text (dash_compact.py GROUPS)
const STAGE_CELLS: [number, number][] = [[1, 3], [4, 6], [7, 8], [9, 11], [12, 14]];

const str = (v: Cell | undefined) => (v === undefined || v === null ? "" : String(v));
const num = (v: Cell | undefined): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const show = (v: Cell | undefined) => (typeof v === "number" ? numText(v) : str(v) || "—");

function Pct({ v, sub, color }: { v: Cell | undefined; sub?: string; color?: string }) {
  const n = num(v);
  if (n === null) return <span className="text-muted">{str(v) || "—"}</span>;
  return (
    <div className="rp-pct" style={color ? ({ "--rp-c": color } as React.CSSProperties) : undefined}>
      <b>{Math.round(n * 100)}%</b>
      <div className="rp-meter" aria-hidden><span style={{ width: `${Math.max(0, Math.min(100, n * 100))}%` }} /></div>
      {sub && <small>{sub}</small>}
    </div>
  );
}

/** A heat cell: the share as a tint of the line's colour (more done = deeper). */
function Heat({ v, color }: { v: Cell | undefined; color: string }) {
  const n = num(v);
  if (n === null) return <td className="rp-heat text-muted">{str(v) || "—"}</td>;
  const pct = Math.round(n * 100);
  return <td className="rp-heat" style={{ background: `color-mix(in srgb, ${color} ${Math.round(8 + n * 30)}%, var(--surface))` }}>{pct}%</td>;
}

export function ReportDashboard({ dash }: { dash: { top?: string; blocks?: Block[] } | undefined }) {
  const blocks = dash?.blocks ?? [];
  const at = (r: number, c: number) => blocks.find((b) => b[0] === r && b[1] === c)?.[2] ?? null;
  const title = (r: number) => str(at(r, 2)?.[0]?.[0]);
  if (!blocks.length) return <div className="rp-card rp-empty">Nothing to show for this day.</div>;

  const reportDay = at(18, 3), stages = at(25, 2), byStatus = at(31, 19), doneLeft = at(36, 19), dayNight = at(41, 19);
  const targets = [at(46, 19), at(51, 19), at(56, 19)], captions = at(30, 2)?.[0] ?? [];
  const tx = at(63, 2), mb = at(63, 10), lv = at(73, 2), delayed = at(80, 2) ?? [];

  return (
    <div className="rp-cards">
      {/* plan status per line */}
      <h2 className="rp-h">{title(4)}</h2>
      {LINES.map((l) => {
        const g = at(l.row, 3);
        if (!g) return null;
        const tiles = [0, 3, 6, 8, 11].map((c) => ({ label: str(g[0]?.[c]), value: g[1]?.[c], sub: str(g[2]?.[c]) }));
        return (
          <section key={l.row} className="rp-line" style={{ "--rp-c": l.c } as React.CSSProperties} aria-label={l.name}>
            <div className="rp-line-name">{l.name}</div>
            <div className="rp-tiles">
              {tiles.map((t, k) => (
                <div key={k} className="rp-tile" title={t.sub}>
                  <div className="rp-tile-l">{t.label}</div>
                  <div className={`rp-tile-v ${k === 4 && num(t.value) ? "bad" : ""}`} style={k === 1 ? { color: l.c } : undefined}>{show(t.value)}</div>
                  <div className="rp-tile-s">{t.sub}</div>
                </div>
              ))}
            </div>
          </section>
        );
      })}

      {/* the report day */}
      {reportDay && (
        <>
          <h2 className="rp-h">{title(17)}</h2>
          <section className="rp-card">
            <div className="rp-tiles">
              {[0, 2, 4, 6, 8, 10, 12].map((c) => (
                <div key={c} className="rp-tile">
                  <div className="rp-tile-l">{str(reportDay[0]?.[c])}</div>
                  <div className="rp-tile-v">{show(reportDay[1]?.[c])}</div>
                  <div className="rp-tile-s">{str(reportDay[2]?.[c])}</div>
                </div>
              ))}
            </div>
          </section>
        </>
      )}

      {/* done per stage */}
      {stages && (
        <>
          <h2 className="rp-h">{title(22)}</h2>
          <section className="rp-card rp-scroll">
            <table className="rp-t">
              <tbody>
                <tr className="k-head"><td>Line</td>{STAGES.map((s) => <td key={s}>{s}</td>)}</tr>
                {stages.map((r, i) => (
                  <tr key={i}>
                    <td style={{ color: LINE_COLOR[str(r[0])] }}>{str(r[0])}</td>
                    {STAGE_CELLS.map(([p, t], k) => <td key={k}><Pct v={r[p]} sub={str(r[t])} color={LINE_COLOR[str(r[0])]} /></td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}

      {/* output vs target */}
      <h2 className="rp-h">{title(29)}</h2>
      <div className="rp-grid3">
        {targets.map((t, k) => {
          if (!t) return null;
          const made = num(t[1]?.[1]) ?? 0, target = num(t[2]?.[2]) ?? 0, color = LINES[k].c;
          return (
            <section key={k} className="rp-card">
              <h3 className="rp-card-title" style={{ borderLeftColor: color }}>{str(captions[k * 5]) || LINES[k].name}</h3>
              <div className="rp-chart">
                <div className="rp-tiles" style={{ gridTemplateColumns: "1fr 1fr" }}>
                  <div className="rp-tile"><div className="rp-tile-l">Finished by record</div><div className="rp-tile-v" style={{ color }}>{made.toLocaleString("en-US")}</div></div>
                  <div className="rp-tile"><div className="rp-tile-l">Target a day</div><div className="rp-tile-v">{target.toLocaleString("en-US")}</div></div>
                </div>
                <Pct v={target ? made / target : ""} sub={str(t[1]?.[0])} color={color} />
              </div>
            </section>
          );
        })}
      </div>

      {/* MOs by status | units done vs remaining | pieces day vs night */}
      <div className="rp-grid3">
        {byStatus && (
          <Bars caption={str(at(45, 2)?.[0]?.[0]) || "Number of MOs by status"} rows={byStatus}
            series={[["Completed", "var(--ok-fg)"], ["In progress", "var(--viz-2)"], ["Delayed", "var(--bad-fg)"]]} />
        )}
        {doneLeft && (
          <Bars caption={str(at(45, 2)?.[0]?.[5]) || "Units done vs remaining"} rows={doneLeft}
            series={[["Done", "var(--viz-1)"], ["Remaining", "var(--surface-3)"]]} share />
        )}
        {dayNight && (
          <Bars caption={str(at(45, 2)?.[0]?.[10]) || "Pieces recorded per stage · Day vs Night"} rows={dayNight}
            series={[["Day", "var(--viz-5)"], ["Night", "var(--viz-4)"]]} />
        )}
      </div>

      {/* component progress */}
      <h2 className="rp-h">{title(61)}</h2>
      <div className="rp-grid3">
        {tx && <Progress name={LINE_LOOK.TX.name} color={LINE_LOOK.TX.color} heads={["Cut", "Bend", "Weld", "Paint", "Delivery"]} rows={tx.map((r) => [r[0], ...r.slice(1, 6)])} />}
        {mb && <Progress name={LINE_LOOK.MB.name} color={LINE_LOOK.MB.color} heads={["Cut", "Bend", "Weld", "Paint"]} rows={mb.map((r) => [r[0], ...r.slice(2, 6)])} />}
        {lv && <Progress name={LINE_LOOK.LV.name} color={LINE_LOOK.LV.color} heads={["Cut", "Bend", "Weld", "Paint"]} rows={lv.map((r) => [r[0], ...r.slice(1, 5)])} />}
      </div>

      {/* delayed MOs */}
      <h2 className="rp-h">{title(78)}</h2>
      {delayed.length > 0 && (
        <section className="rp-card rp-scroll">
          <table className="rp-t">
            <tbody>
              <tr className="k-head">{["MO", "SOI", "Line", "Planned", "Done", "Left", "Due", "Days late", "Achieved", "Product  ·  FG / BOM"].map((h) => <td key={h}>{h}</td>)}</tr>
              {Array.from({ length: Math.ceil(delayed.length / 2) }, (_, k) => {
                const a = delayed[k * 2], b = delayed[k * 2 + 1] ?? [];
                return [
                  <tr key={`${k}a`} className={k % 2 ? "k-altFirst" : "k-first"}>
                    <td>{str(a[0])}</td><td>{str(a[1])}</td><td>{str(a[3])}</td>
                    <td className="rp-num">{show(a[4])}</td><td className="rp-num">{show(a[5])}</td><td className="rp-num">{show(a[6])}</td>
                    <td>{str(a[7])}</td><td className="rp-num" style={{ color: "var(--bad-fg)", fontWeight: 700 }}>{show(a[8])}</td>
                    <td><Pct v={a[9]} /></td><td className="rp-wrap">{str(a[10])}</td>
                  </tr>,
                  <tr key={`${k}b`} className={k % 2 ? "k-alt" : "k-row"}>
                    <td className="text-muted">{str(b[0])}</td><td colSpan={9} className="rp-wrap text-muted">{str(b[1])}</td>
                  </tr>,
                ];
              })}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}

/** Bars per row of a chart table (label, then one value per series): side by side, or as shares of the row (share). */
function Bars({ caption, rows, series, share = false }: { caption: string; rows: Grid; series: [string, string][]; share?: boolean }) {
  const max = Math.max(1, ...rows.map((r) => (share ? series.reduce((s, _, k) => s + (num(r[k + 1]) ?? 0), 0) : Math.max(...series.map((_, k) => num(r[k + 1]) ?? 0)))));
  return (
    <section className="rp-card">
      <h3 className="rp-card-title">{caption}</h3>
      <div className="rp-chart">
        <div className="rp-legend">{series.map(([n, c]) => <span key={n}><i style={{ background: c, outline: "1px solid var(--border)" }} />{n}</span>)}</div>
        {rows.filter((r) => str(r[0])).map((r) => {
          const vals = series.map((_, k) => num(r[k + 1]) ?? 0);
          const tip = series.map(([n], k) => `${n} ${vals[k].toLocaleString("en-US")}`).join("  ·  ");
          return (
            <div key={str(r[0])} className="rp-chart-row" title={`${str(r[0])}  ·  ${tip}`}>
              <span>{str(r[0])}</span>
              {share ? (
                <div className="rp-stack">{vals.map((v, k) => <i key={k} style={{ width: `${(v / max) * 100}%`, background: series[k][1] }} />)}</div>
              ) : (
                <div style={{ display: "grid", gap: 2 }}>{vals.map((v, k) => <div key={k} className="rp-stack"><i style={{ width: `${(v / max) * 100}%`, background: series[k][1] }} /></div>)}</div>
              )}
              <span className="tabnum" style={{ fontSize: 12 }}>{vals.map((v) => v.toLocaleString("en-US")).join(" / ")}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function Progress({ name, color, heads, rows }: { name: string; color: string; heads: string[]; rows: Cell[][] }) {
  return (
    <section className="rp-card rp-scroll">
      <h3 className="rp-card-title" style={{ borderLeftColor: color }}>{name}</h3>
      <table className="rp-t">
        <tbody>
          <tr className="k-head"><td>Component</td>{heads.map((h) => <td key={h} style={{ textAlign: "center" }}>{h}</td>)}</tr>
          {rows.map((r, i) => <tr key={i}><td>{str(r[0])}</td>{heads.map((h, k) => <Heat key={h} v={r[k + 1]} color={color} />)}</tr>)}
        </tbody>
      </table>
    </section>
  );
}
