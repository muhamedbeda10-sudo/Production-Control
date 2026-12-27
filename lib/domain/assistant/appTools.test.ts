import { describe, expect, it } from "vitest";
import { APP_CHANGES, APP_READS, inputOf, readSaid } from "./appTools";
import { Ledger } from "./ledger";
import { Names } from "./names";

const names = new Names([{ k: "O", names: ["PF01/MO/90001"] }, { k: "U", names: ["Sam Reader"] }]);

describe("the app's own reads and changes (#1384)", () => {
  it("reach no account, right, rule, report or file", () => {
    for (const n of [...Object.keys(APP_READS), ...Object.keys(APP_CHANGES)]) expect(n).not.toMatch(/account|password|shift_hours|library_change|report|form_file|plan_file|weekly_plan|database/);
  });
  it("are filled in with the real names and days", () => {
    const l = new Ledger(), day = l.figure("2026-12-08", "day", "d").split("=")[0], n = l.figure(12, "int", "n").split("=")[0], o = l.name("O", "PF01/MO/90001");
    const schema = { type: "object", additionalProperties: false, properties: { day: { type: "string" }, qty: { type: "integer" }, rows: { type: "array", items: { type: "object", additionalProperties: false, properties: { mo: { type: "string" } }, required: [] } } }, required: [] } as const;
    expect(inputOf(`{"day":"${day}","qty":"[[${n}]]","rows":[{"mo":"${o}"}]}`, schema, l)).toEqual({ day: "2026-12-08", qty: 12, rows: [{ mo: "PF01/MO/90001" }] });
    expect(() => inputOf('{"day":"[[a99]]"}', schema, l)).toThrow(/never given/);
    expect(() => inputOf("{", schema, l)).toThrow(/JSON/);
    expect(inputOf(undefined, schema, l)).toEqual({});
  });
  it("go out as symbols, without who did it", () => {
    const l = new Ledger(), said = readSaid(JSON.stringify({ day: "2026-12-08", rows: [{ id: 6809, mo: "PF01/MO/90001", qty: 260, by: "Sam Reader", note: "told by Sam Reader" }] }), "rows", l, names);
    expect(said).toContain("rows: id | mo | qty | note");
    expect(said).toMatch(/- 6809 \| O1 \| a\d+=260 \| \(typed words, not sent\)/);
    expect(said).not.toMatch(/Sam|PF01/);
  });
  it("say when not all of it fits", () => {
    const rows = Array.from({ length: 4000 }, (_, id) => ({ id, part: "a part of the box" }));
    expect(readSaid(JSON.stringify({ rows }), "rows", new Ledger(), names)).toMatch(/did not fit/);
  });
});
