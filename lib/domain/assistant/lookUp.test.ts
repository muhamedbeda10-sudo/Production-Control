import { describe, expect, it } from "vitest";
import { Ledger } from "./ledger";
import { daysOf, formatOf, lookSaid, lookSql, tableOf } from "./lookUp";
import { Names } from "./names";

// The assistant's general read (#1384): what a query may name, and what of its rows goes out.

const names = new Names([{ k: "O", names: ["PF01/MO/90001"] }, { k: "B", names: ["40099E11M11", "FG-40099"], as: new Map([["FG-40099", "40099E11M11"]]) }, { k: "C", names: ["Blue Desert"] }]);
const raws = (m: string) => (m === "40099E11M11" ? [m, "FG-40099"] : [m]);
const desk = () => { const l = new Ledger(); l.name("O", "PF01/MO/90001"); l.name("B", "40099E11M11"); l.figure("2026-12-04", "day", "d"); l.figure(12, "int", "n"); return l; };
const sql = (s: string) => lookSql(s, desk(), raws, ["User", "ApiToken", "TrackRow", "TrackRowLive", "AuditLog"]);

describe("a query of the assistant", () => {
  it("gets the real names and figures in the place of its symbols", () => {
    expect(sql(`SELECT done FROM "FactStage" WHERE mo = 'O1' AND day = 'a1'`)).toBe(`SELECT done FROM "FactStage" WHERE mo IN ('PF01/MO/90001') AND day = '2026-12-04'`);
    expect(sql(`SELECT sum(qty) FROM "FactPaper" WHERE bom IN ('[[B1]]') AND qty > [[a2]]`)).toContain(`IN ('40099E11M11', 'FG-40099') AND qty > 12`);
    expect(sql(`SELECT mo FROM "FactStage" WHERE bom <> 'B1' AND day >= '[[a1]]'`)).toContain(`bom NOT IN ('40099E11M11', 'FG-40099') AND day >= '2026-12-04'`);
    expect(sql(`SELECT "left", left_side.day FROM "FactStage" AS left_side LEFT JOIN "Machine" x ON x.id = 1 WHERE machine = 'B1-16'`)).toContain("'B1-16'");
    expect(() => sql(`SELECT done FROM "FactStage" WHERE mo = '[[O9]]'`)).toThrow(/never given/);
  });
  it("reads the tables of production alone", () => {
    for (const t of ["User", "ApiToken", "TrackRow", "TrackRowLive", "AuditLog"]) expect(() => sql(`SELECT id FROM "${t}"`), t).toThrow(/cannot be read/);
    for (const s of [`SELECT usename FROM pg_user`, `SELECT 1 FROM information_schema.tables`, `SELECT query_to_xml('x')`, `SELECT current_user`]) expect(() => sql(s), s).toThrow();
  });
  it("gives no words typed by people, no row whole and no name in pieces", () => {
    for (const s of [`SELECT note FROM "FactPaper"`, `SELECT "recordedBy" FROM "MachineDowntime"`, `SELECT reason FROM "MachineDowntime"`, `SELECT * FROM "FactPaper"`, `SELECT p.* FROM "FactPaper" p`, `SELECT p FROM "FactPaper" p`, `SELECT p::text FROM "FactPaper" AS p`, `SELECT row_to_json(p) FROM "FactPaper" p`, `SELECT left(mo, 4) FROM "FactPaper"`, `SELECT mo /* x */ FROM "FactPaper"`, `SELECT mo -- x`]) expect(() => sql(s), s).toThrow();
    for (const s of [`SELECT 777 AS pieces FROM "FactPaper"`, `SELECT mo, 777 AS pieces FROM "FactPaper"`]) expect(() => sql(s), s).toThrow();
    for (const s of [`SELECT count(*) FROM "FactPaper" p WHERE p.qty * 2 > 4`, `SELECT "reasonCode" FROM "MachineDowntime"`, `SELECT p.mo, q.mo FROM "FactPaper" p JOIN "FactPaper" q ON p.id = q.id`]) expect(() => sql(s), s).not.toThrow();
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
