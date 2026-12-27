import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Ledger } from "./ledger";
import { daysOf, formatOf, LOOK_COLUMNS, LOOK_TABLES, lookSaid, lookSql, tableOf } from "./lookUp";
import { Names } from "./names";

// The assistant's general read (#1384): what a query may name, and what of its rows goes out.

const names = new Names([{ k: "O", names: ["PF01/MO/90001"] }, { k: "B", names: ["40099E11M11", "FG-40099"], as: new Map([["FG-40099", "40099E11M11"]]) }, { k: "C", names: ["Blue Desert"] }]);
const raws = (m: string) => (m === "40099E11M11" ? [m, "FG-40099"] : [m]);
const desk = () => { const l = new Ledger(); l.name("O", "PF01/MO/90001"); l.name("B", "40099E11M11"); l.figure("2026-12-04", "day", "d"); l.figure(12, "int", "n"); return l; };
const sql = (s: string) => lookSql(s, desk(), raws, ["User", "ApiToken", "TrackRow", "TrackRowLive", "AuditLog"]);

describe("a query of the assistant", () => {
  it("gets the real names and figures in the place of its symbols", () => {
    expect(sql(`SELECT done FROM "FactStage" WHERE mo = 'O1' AND day = 'a1'`)).toBe(`SELECT done FROM "FactStage" WHERE mo IN ('PF01/MO/90001') AND day = '2026-12-04'`);
    expect(sql(`SELECT sum(qty) FROM "PaperRow" WHERE bom IN ('[[B1]]') AND qty > [[a2]]`)).toContain(`IN ('40099E11M11', 'FG-40099') AND qty > 12`);
    expect(sql(`SELECT mo FROM "FactStage" WHERE bom <> 'B1' AND day >= '[[a1]]'`)).toContain(`bom NOT IN ('40099E11M11', 'FG-40099') AND day >= '2026-12-04'`);
    expect(sql(`SELECT "left", left_side.day FROM "FactStage" AS left_side LEFT JOIN "Machine" x ON x.id = 1 WHERE machine = 'B1-16'`)).toContain("'B1-16'");
    expect(() => sql(`SELECT done FROM "FactStage" WHERE mo = '[[O9]]'`)).toThrow(/never given/);
  });
  it("reads the tables of production alone", () => {
    for (const t of ["User", "ApiToken", "TrackRow", "TrackRowLive", "AuditLog"]) expect(() => sql(`SELECT id FROM "${t}"`), t).toThrow(/cannot be read/);
    for (const s of [`SELECT usename FROM pg_user`, `SELECT 1 FROM information_schema.tables`, `SELECT query_to_xml('x')`, `SELECT current_user`]) expect(() => sql(s), s).toThrow();
  });
  it("gives no words typed by people, no row whole and no name in pieces", () => {
    for (const q of [`SELECT note FROM "FactPaper"`, `SELECT NOTE AS said FROM "FactPaper"`, `SELECT "recordedBy" FROM "MachineDowntime"`, `SELECT * FROM "FactPaper"`, `SELECT p.* FROM "FactPaper" p`, `SELECT p FROM "FactPaper" p`, `SELECT p::text FROM "FactPaper" AS p`, `SELECT ("FactPaper")::text AS x FROM "FactPaper"`, `SELECT row_to_json(p) FROM "FactPaper" p`, `SELECT left(mo, 4) AS mo FROM "FactPaper"`, `SELECT mo /* x */ FROM "FactPaper"`, `SELECT mo -- x`,
      `SELECT c FROM "FactPaper" AS p(a, b, c)`, `SELECT c FROM "FactPaper" sum(a, b, c)`, `WITH t(a, b, c) AS (SELECT id, day, shift FROM "FactPaper") SELECT c FROM t`, `WITH t AS (TABLE "DeptAsk") SELECT id FROM t`, `SELECT stage FROM "FactPaper" WHERE stage LIKE'\\' , note AS x`, `SELECT stage AS "it's" FROM "FactPaper"`, `SELECT stage FROM "FactPaper" WHERE stage = E'a'`,
      `SELECT "ts_stat"('select 1') AS x FROM "Machine"`, `SELECT ts_stat('select 1') AS x FROM "Machine"`, `SELECT pg_read_file('x') AS x FROM "Machine"`, `SELECT set_config('role', 'none', true) AS x FROM "Machine"`, `SELECT repeat('x', 100) AS x FROM "Machine"`, `SELECT x FROM pg_roles`, `SELECT id FROM public."Machine"`, `WITH t AS (SELECT id, name FROM "Machine") SELECT t FROM t`, `SELECT name FROM "Machine"; SELECT 1`, `DELETE FROM "Machine"`]) expect(() => sql(q), q).toThrow();
  });
  it("gives back no figure and no name as something else", () => {
    for (const q of [`SELECT 777 AS pieces FROM "FactPaper"`, `SELECT mo, 777 AS pieces FROM "FactPaper"`, `SELECT '596' AS made FROM "FactPaper"`, `SELECT 500+96 AS made FROM "FactPaper"`, `SELECT CASE WHEN true THEN 596 END AS made FROM "FactPaper"`, `SELECT sum(done)+50 AS made FROM "FactStage"`, `SELECT 100 * 1 AS made FROM "FactStage"`, `SELECT coalesce(sum(done), 596) AS made FROM "FactStage"`, `SELECT x.made FROM (SELECT 596 AS made FROM "Machine") x`,
      `SELECT "moWritten" AS written FROM "FactPaper"`, `SELECT max(mo) FROM "FactPaper"`, `SELECT mo AS stage FROM "FactPaper"`, `SELECT mo || bom AS mo FROM "FactPaper"`, `SELECT x.a FROM (SELECT mo a FROM "FactPaper") x`]) expect(() => sql(q), q).toThrow();
  });
  it("takes the queries that are asked every day", () => {
    for (const q of [`SELECT count(*) FROM "FactPaper" p WHERE p.qty * 2 > 4`, `SELECT "reasonCode" FROM "MachineDowntime"`, `SELECT p.mo, q.mo FROM "FactPaper" p JOIN "FactPaper" q ON p.id = q.id`,
      `SELECT component, coalesce(sum(units), 0) AS units FROM "FactPaper" GROUP BY component`, `SELECT dept, round(avg(achieved)::numeric, 2) AS rate FROM "FactDept" WHERE day = 'a1' GROUP BY dept`, `SELECT mo, done / nullif(plan, 0) AS share FROM "FactStage"`, `SELECT stage, sum(done) * 100.0 / sum(plan) AS percent FROM "FactStage" GROUP BY 1 ORDER BY 2 DESC LIMIT 10`,
      `SELECT DISTINCT ON ("logRow") "logRow", qty FROM "FactPaper" WHERE qty > 596`, `SELECT m.name, count(DISTINCT s.date::date) AS days, sum(s.hours) AS hours FROM "MachineDowntime" s JOIN "Machine" m ON m.id = s."machineId" WHERE s.date >= 'a1' GROUP BY m.name HAVING count(*) > 2`,
      `WITH last AS (SELECT max(day) AS day FROM "FactDay"), d AS (SELECT f.machine, f.day, sum(f."dayPcs" + f."nightPcs") AS pieces FROM "FactMachine" f, last WHERE f.machine IS NOT NULL AND f.day > last.day - interval '7 days' GROUP BY f.machine, f.day) SELECT machine, day::date AS day, pieces, row_number() OVER (PARTITION BY machine ORDER BY pieces DESC) AS place, avg(pieces) OVER (ORDER BY day ROWS 6 PRECEDING) AS level FROM d ORDER BY pieces DESC`,
      `SELECT max(mo) AS mo, count(mo) AS orders, sum(CASE WHEN line = 'TR' AND done > 5 THEN done ELSE 0 END) AS made, count(*) FILTER (WHERE left > 3) AS late FROM "FactStage" GROUP BY bom`, `SELECT extract(week FROM day) AS week, to_char(day, 'YYYY-MM') AS month_of, string_agg(DISTINCT stage, ', ') AS stages FROM "FactPaper" GROUP BY 1, 2`,
      `SELECT x.machine, x.pieces FROM (SELECT machine, sum(qty) pieces FROM "FactPaper" GROUP BY machine) x WHERE x.pieces > 100 UNION ALL SELECT name, 0 * id AS pieces FROM "Machine"`, `SELECT mo, (SELECT count(*) FROM "FactPaper" p WHERE p.mo = s.mo) AS papers FROM "FactStage" s WHERE EXISTS (SELECT 1 FROM "Machine")`, `SELECT day, "group", pieces FROM "FactDeptShift" WHERE shift IN ('Day', 'Night') AND day BETWEEN '2026-12-01' AND '2026-12-08'`]) expect(() => sql(q), q).not.toThrow();
  });
  it("reads the columns its views hold, and tells of no other", () => {
    const views: Record<string, string> = {}, bare = (cols: string) => cols.replace(/nullif\("\w+", '[^']*'\) AS /g, "").replace(/[",]/g, "");
    for (const m of ["20270201090000_assistant_look", "20270201100000_assistant_look_once"]) for (const [, t, cols] of readFileSync(`prisma/migrations/${m}/migration.sql`, "utf8").matchAll(/CREATE VIEW look\."(\w+)" AS SELECT (?:DISTINCT ON \([^)]*\) )?(.*?) FROM public\./g)) views[t] = bare(cols);
    expect(views).toEqual(LOOK_COLUMNS);
    expect(Object.keys(LOOK_TABLES)).toEqual(Object.keys(LOOK_COLUMNS));
    for (const [t, about] of Object.entries(LOOK_TABLES)) for (const [, c] of about.matchAll(/"(\w+)"/g)) expect(` ${LOOK_COLUMNS[t]} `, `${t}.${c}`).toContain(` ${c} `);
  });
  it("says which days it is of", () => {
    expect(daysOf(`x BETWEEN '2026-12-03' AND '2026-12-08'`)).toEqual({ from: "2026-12-03", to: "2026-12-08" });
    expect(daysOf("SELECT 1")).toBeNull();
  });
});

describe("what comes back", () => {
  const rows = [{ day: "2026-12-04", mo: "PF01/MO/90001", bom: "FG-40099", who: "for Blue Desert", pieces: 40, late_share: 0.25, counted: true, empty: null }];
  it("goes out as symbols and figures, never a name", () => {
    const l = new Ledger(), said = lookSaid(tableOf(rows, names), "pieces of [[O1]]", false, l, names);
    expect(said).not.toMatch(/PF01|40099|Desert/);
    expect(said).toMatch(/O1 \| B1 \| for C1 \| a\d+=40 \| a\d+=0\.25 \| yes \| empty$/);
    const a = /(a\d+)=40\b/.exec(said)![1];
    expect(l.filled(`[[${a}]]`)).toBe("40");
    expect(l.readsIn(`[[${a}]]`)[0].title).toBe("Worked out from the records");
  });
  it("knows what each column is", () => {
    expect(["day", "pieces", "late_share", "mo"].map((c) => formatOf(c, rows))).toEqual(["day", "int", "pct", "text"]);
    expect(tableOf(rows, names).rows[0].bom).toBe("40099E11M11");
    expect(() => tableOf([{ a: { b: 1 } }], names)).toThrow(/whole row/);
  });
  it("says that there is more than it shows", () => {
    const many = Array.from({ length: 70 }, (_, n) => ({ n }));
    expect(lookSaid(tableOf(many, names), "x", false, new Ledger(), names).split("\n")).toHaveLength(62);
    expect(lookSaid(tableOf([], names), "x", false, new Ledger(), names)).toMatch(/no row/);
  });
});
