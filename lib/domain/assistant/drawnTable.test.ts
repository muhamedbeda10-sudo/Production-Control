import { describe, expect, it } from "vitest";
import { isPhone, isPhoneReady } from "../phone";
import { tableIn } from "./drawnTable";
import { Ledger } from "./ledger";
import { Names } from "./names";
import { lookOf, seenIn } from "./seen";

const ORDERS = ["PF01/MO/1", "PF01/MO/2"], BOMS = ["B-ONE", "B-TWO"];
const drawn = (...lines: string[]) => tableIn(lines.join("\n"), ORDERS, BOMS);

describe("a table of an answer, drawn by the app", () => {
  it("puts the model first with its order under it, from two columns or from one", () => {
    const two = drawn("Late:", "", "| Order | BoM | Days late |", "|---|---|---|", "| PF01/MO/1 | B-ONE | 20 |", "| PF01/MO/2 | B-TWO | 8 |");
    expect(two.rest).toBe("Late:");
    expect(two.table!.columns).toEqual([{ head: "Order", kind: "order" }, { head: "Days late", kind: "number", bar: "late" }]);
    expect(two.table!.rows[0]).toEqual([{ text: "B-ONE", sub: "PF01/MO/1" }, { text: "20", n: 20 }]);
    expect(drawn("| Order | Left |", "|---|---|", "| B-TWO (PF01/MO/2) | 3 |").table!.rows[0][0]).toEqual({ text: "B-TWO", sub: "PF01/MO/2" });
  });
  it("draws no bar where the rows are equal, and says a long cell under the table", () => {
    const { table } = drawn("| Machine | Pieces | Why |", "|---|---|---|", "| GF | 5 | a reason much longer than a cell can hold |", "| VT | 5 | - |");
    expect(table!.columns).toEqual([{ head: "Machine", kind: "text" }, { head: "Pieces", kind: "number" }]);
    expect(table!.notes).toEqual(["GF: a reason much longer than a cell can hold"]);
  });
  it("leaves a table that does not hold together as it was written", () => {
    const text = "| A | B |\n|---|---|\n| 1 |";
    expect(tableIn(text, [], [])).toEqual({ rest: text, table: null });
  });
});

describe("the thing drawn under an answer", () => {
  const only = (is: Record<string, string>) => (c: string) => is[c] ?? null, day = "2026-12-08";
  it("is the one order the reads and the words are both about", () => {
    const seen = seenIn("orders", only({ mo: ORDERS[0] }), day);
    expect(lookOf(seen, { orders: [ORDERS[0]], boms: [], words: "It is late." })).toEqual({ kind: "order", id: ORDERS[0], day });
    expect(lookOf(seen, { orders: ORDERS, boms: [], words: "Both are late." })).toBeNull();
    expect(lookOf(seen, { orders: [ORDERS[0]], boms: [], words: "| a |\n" })).toBeNull();
  });
  it("is a line only where the line itself was read, and never beside named orders", () => {
    expect(seenIn("orders", only({ line: "TR" }), day)).toEqual([]);
    const line = seenIn("lines", only({ line: "TR" }), day);
    expect(lookOf(line, { orders: [], boms: [], words: "Going well." })).toMatchObject({ kind: "line", id: "TR" });
    expect(lookOf(line, { orders: [ORDERS[0]], boms: [], words: "Going well." })).toBeNull();
  });
});

describe("a name said otherwise", () => {
  it("goes out as the symbol of the name it is known by", () => {
    const ledger = new Ledger(), names = new Names([{ k: "B", names: ["40015E11M11", "TX-40015-A"], as: new Map([["TX-40015-A", "40015E11M11"]]) }]);
    expect(names.hidden("tx-40015-a", ledger)).toBe(names.hidden("40015E11M11", ledger));
  });
});

describe("a phone", () => {
  const says = (h: Record<string, string>) => isPhone({ get: (n) => h[n] ?? null });
  it("is known by the browser's own word first, then by its name", () => {
    expect(says({ "sec-ch-ua-mobile": "?1" })).toBe(true);
    expect(says({ "sec-ch-ua-mobile": "?0", "user-agent": "Android Mobile" })).toBe(false);
    expect(says({ "user-agent": "Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/143 Mobile Safari" })).toBe(true);
    expect(says({ "user-agent": "Mozilla/5.0 (Linux; Android 15; Tablet) Chrome/143 Safari" })).toBe(false);
    expect(says({})).toBe(false);
  });
  it("asks by itself only what is on its list", () => expect(["today", "delete"].map(isPhoneReady)).toEqual([true, false]));
});
