import { describe, it, expect } from "vitest";
import { groupCloseoutEntries, splitRowsUnderParents, clusterBySoi, closeoutSameKey, bomOfFgCode, closeoutRowBom, closeoutRowBomLabel, blockedItem, cancelLocked, cancelsOpenRow, reasonNotes, moTypedNote, isCancelledStatus, isOpenStatus, waitsOnSomeone, EMPTY_CLOSEOUT_FILTERS, filterCloseoutEntries, parseStoredCloseoutFilters, visibleCloseoutEntries, isDoneStatus, statusTone, type CloseoutEntryView, closeoutItemTotals, closeoutScopeKey, closeoutScopeLabel, parseCloseoutScope, singleDayOf } from "./closeout";

describe("status and notes helpers", () => {
  it("colours a status by what it means", () => {
    expect(statusTone("Done")).toBe("ok");
    expect(statusTone(" closed ")).toBe("ok");
    expect(statusTone("Pending")).toBe("warn");
    expect(statusTone("Blocked")).toBe("bad");
    expect(statusTone("Cancelled")).toBe("bad");
    expect(statusTone("MO to be close")).toBe("muted");
    expect(statusTone(null)).toBe("muted");
    expect(isDoneStatus("done")).toBe(true);
    expect(isDoneStatus("MO to be close")).toBe(false);
  });

  it("keeps a row waiting until it is Done, Blocked or Cancelled", () => {
    expect(waitsOnSomeone("MO to be close")).toBe(true);
    expect(waitsOnSomeone("Pending")).toBe(true);
    expect(waitsOnSomeone("waiting on QC")).toBe(true);
    expect(waitsOnSomeone("Done")).toBe(false);
    expect(waitsOnSomeone("Blocked")).toBe(false);
    expect(waitsOnSomeone("canceled")).toBe(false);
  });

  it("pulls the ERP's bracketed item out of a note", () => {
    expect(blockedItem("[T-SSS-5MM] SS- Sheet 5mm would become negative")).toBe("T-SSS-5MM");
    expect(blockedItem("Done")).toBeNull();
  });
});

describe("filterCloseoutEntries", () => {
  const row = (over: Partial<CloseoutEntryView>): CloseoutEntryView => ({
    id: 1, dateISO: "2026-09-06", soi: "S01035-1", fgCode: "FB-022-14003E11M11", product: "Tank", closeoutMo: "SF01/MO/06234",
    qty: 5, status: "MO to be close", tone: "muted", done: false, doneAtISO: null, version: "", recordedBy: null, by: null, source: "manual", fgGuessed: false, mo: null, line: "TR", splitFromId: null, bom: { boms: [], via: null }, notes: [], ...over,
  });
  const rows = [
    row({ id: 1, mo: "PF01/MO/36536" }),
    row({ id: 2, soi: "S01194-4", fgCode: "FB-051-12005E14M13", product: "Top Cover", closeoutMo: "SF01/MO/13996-002", status: "Done", notes: [{ id: 1, text: "closed fine", atISO: "2026-09-06T10:00:00Z", by: null, blockedItem: null }] }),
    row({ id: 3, soi: null, product: "Tank", closeoutMo: "SF01/MO/15890-002", status: "Pending", notes: [{ id: 2, text: "[T-SSS-5MM] would become negative", atISO: "2026-09-06T11:00:00Z", by: null, blockedItem: "T-SSS-5MM" }] }),
    row({ id: 4, closeoutMo: "", source: "painting", fgGuessed: true }),
  ];
  const ids = (f: Partial<typeof EMPTY_CLOSEOUT_FILTERS>) => filterCloseoutEntries(rows, { ...EMPTY_CLOSEOUT_FILTERS, ...f }).map((r) => r.id);
  it("passes everything through with empty filters", () => {
    expect(ids({})).toEqual([1, 2, 3, 4]);
  });
  it("narrows by product, status and notes", () => {
    expect(ids({ product: "Tank" })).toEqual([1, 3, 4]);
    expect(ids({ status: "Done" })).toEqual([2]);
    expect(ids({ notes: "with" })).toEqual([2, 3]);
    expect(ids({ notes: "without" })).toEqual([1, 4]);
  });
  it("searches by who recorded the row", () => {
    expect(filterCloseoutEntries([row({ id: 1, by: "Muhamed Beda" }), row({ id: 2, by: null })], { ...EMPTY_CLOSEOUT_FILTERS, q: "beda" }).map((r) => r.id)).toEqual([1]);
  });
  it("finds the rows born from a closing that still need the ERP's MO, or a checked FG-CODE", () => {
    expect(ids({ mo: "missing" })).toEqual([4]);
    expect(ids({ mo: "guessed" })).toEqual([4]);
  });
  it("searches SOI, FG-CODE, MO, product and the notes, any case", () => {
    expect(ids({ q: "s01194" })).toEqual([2]);
    expect(ids({ q: "15890" })).toEqual([3]);
    expect(ids({ q: "fb-051" })).toEqual([2]);
    expect(ids({ q: "t-sss" })).toEqual([3]);
    expect(ids({ q: "06234" })).toEqual([1]);
    expect(ids({ q: "pf01/mo/36536" })).toEqual([1]); // the parent MO
    expect(ids({ q: "nothing" })).toEqual([]);
  });
});

describe("filterCloseoutEntries — the day's own counts as filters", () => {
  const row = (over: Partial<CloseoutEntryView>): CloseoutEntryView => ({
    id: 1, dateISO: "2026-09-06", soi: "S1", fgCode: "FB-022-X", product: "Tank", closeoutMo: "SF01/MO/1",
    qty: 5, status: "MO to be close", tone: "muted", done: false, doneAtISO: null, version: "", recordedBy: null, by: null,
    source: "manual", fgGuessed: false, mo: null, line: "TR", splitFromId: null, bom: { boms: [], via: null }, notes: [], ...over,
  });
  const rows = [
    row({ id: 1 }),
    row({ id: 2, status: "Done", done: true }),
    row({ id: 3, status: "Closed", done: true }),
    row({ id: 4, status: "Blocked" }),
    row({ id: 5, closeoutMo: "", source: "painting" }),
  ];
  const ids = (f: Partial<typeof EMPTY_CLOSEOUT_FILTERS>) => filterCloseoutEntries(rows, { ...EMPTY_CLOSEOUT_FILTERS, ...f }).map((r) => r.id);

  it("shows everything until a closing filter is picked", () => {
    expect(ids({})).toEqual([1, 2, 3, 4, 5]);
  });

  it("'not closed' is every status that is not a closing, not one named status", () => {
    // Blocked and the default both count as open; Done and Closed do not
    expect(ids({ closed: "open" })).toEqual([1, 4, 5]);
  });

  it("'done' takes every closing status, whichever word was used", () => {
    expect(ids({ closed: "done" })).toEqual([2, 3]);
  });

  it("stacks with the other filters rather than replacing them", () => {
    expect(ids({ closed: "open", mo: "missing" })).toEqual([5]);
    expect(ids({ closed: "done", q: "nothing" })).toEqual([]);
  });
});

describe("filterCloseoutEntries — ready to close: open AND its MO is known", () => {
  const row = (over: Partial<CloseoutEntryView>): CloseoutEntryView => ({
    id: 1, dateISO: "2026-09-06", soi: "S1", fgCode: "FB-022-X", product: "Tank", closeoutMo: "SF01/MO/1",
    qty: 5, status: "MO to be close", tone: "muted", done: false, doneAtISO: null, version: "", recordedBy: null, by: null,
    source: "manual", fgGuessed: false, mo: null, line: "TR", splitFromId: null, bom: { boms: [], via: null }, notes: [], ...over,
  });
  const rows = [
    row({ id: 1 }),                                               // open, has MO  → ready
    row({ id: 2, status: "Blocked" }),                            // open, has MO  → ready
    row({ id: 3, closeoutMo: "", source: "painting" }),               // open, no MO
    row({ id: 4, status: "Done", done: true }),                   // closed
    row({ id: 5, status: "Done", done: true, closeoutMo: "" }),       // closed, no MO
  ];
  const ids = (f: Partial<typeof EMPTY_CLOSEOUT_FILTERS>) => filterCloseoutEntries(rows, { ...EMPTY_CLOSEOUT_FILTERS, ...f }).map((r) => r.id);

  it("'has MO' is the exact opposite of 'needs MO'", () => {
    expect(ids({ mo: "has" })).toEqual([1, 2, 4]);
    expect(ids({ mo: "missing" })).toEqual([3, 5]);
  });

  it("together with 'not closed' it is the office's own queue — waiting on the ERP, nothing else", () => {
    expect(ids({ closed: "open", mo: "has" })).toEqual([1, 2]);
  });

  it("leaves out the ones still waiting for their MO, however open they are", () => {
    expect(ids({ closed: "open", mo: "has" })).not.toContain(3);
  });
});

describe("bomOfFgCode — the BOM inside the ERP's finished-good code", () => {
  it("reads the BOM off a code the part prefix leads", () => {
    expect(bomOfFgCode("FB-022-14003E11M11")).toBe("14003E11M11");
    expect(bomOfFgCode("FB-058-10017E11M11")).toBe("10017E11M11");
    expect(bomOfFgCode("FB-052-00005S11")).toBe("00005S11");
  });

  it("tidies what it reads, so one BOM is one option", () => {
    expect(bomOfFgCode("  fb-022-14003e11m11  ")).toBe("14003E11M11");
  });

  it("keeps a BOM that carries dashes of its own", () => {
    expect(bomOfFgCode("FB-024-19970-002")).toBe("19970-002");
  });

  it("gives nothing for a code that does not follow the convention", () => {
    expect(bomOfFgCode("14003E11M11")).toBe("");
    expect(bomOfFgCode("FB-022-")).toBe("");
    expect(bomOfFgCode("")).toBe("");
    expect(bomOfFgCode(null)).toBe("");
    expect(bomOfFgCode(undefined)).toBe("");
  });
});

describe("groupCloseoutEntries — the rows that are the same closing", () => {
  const e = (id: number, over: Partial<CloseoutEntryView> = {}): CloseoutEntryView => ({
    id, dateISO: "2026-09-15", soi: "S01264-1", fgCode: "FB-022-14002E14M14", product: "Tank",
    closeoutMo: "SF01/MO/16192-002", qty: 3, status: "MO to be close", tone: "muted", done: false,
    doneAtISO: null, version: "", recordedBy: null, by: null, source: "painting", fgGuessed: false, mo: null, line: "TR", splitFromId: null, bom: { boms: [], via: null }, notes: [], ...over,
  });

  it("folds three closings of the same MO onto one line carrying the total", () => {
    const g = groupCloseoutEntries([e(1, { qty: 3 }), e(2, { qty: 2 }), e(3, { qty: 4 })]);
    expect(g).toHaveLength(1);
    expect(g[0].qty).toBe(9);
    expect(g[0].rows.map((r) => r.id)).toEqual([1, 2, 3]);
  });

  it("NEVER folds two different Close-out MOs together, however alike they read", () => {
    const g = groupCloseoutEntries([e(1, { closeoutMo: "SF01/MO/16312" }), e(2, { closeoutMo: "SF01/MO/16323" })]);
    expect(g).toHaveLength(2);
  });

  it("keeps a row still to close apart from one already Done", () => {
    const g = groupCloseoutEntries([e(1), e(2, { status: "Done", done: true, tone: "ok" })]);
    expect(g).toHaveLength(2);
  });

  it("adds up the same MO's closings across days", () => {
    const g = groupCloseoutEntries([e(1, { qty: 23, dateISO: "2026-10-04" }), e(2, { qty: 26, dateISO: "2026-10-03" }), e(3, { qty: 3, dateISO: "2026-10-03" })]);
    expect(g).toHaveLength(1);
    expect(g[0].qty).toBe(52);
  });

  it("keeps the days apart while the rows still wait for their MO", () => {
    expect(groupCloseoutEntries([e(1, { closeoutMo: "" }), e(2, { closeoutMo: "", dateISO: "2026-09-14" })])).toHaveLength(2);
  });

  it("separates a different order, finished good or product", () => {
    expect(groupCloseoutEntries([e(1), e(2, { soi: "S01263-1" })])).toHaveLength(2);
    expect(groupCloseoutEntries([e(1), e(2, { fgCode: "FB-051-14002E14M14" })])).toHaveLength(2);
    expect(groupCloseoutEntries([e(1), e(2, { product: "Top Cover" })])).toHaveLength(2);
  });

  it("groups the born rows still waiting for an MO, so it is typed once", () => {
    const g = groupCloseoutEntries([e(1, { closeoutMo: "" }), e(2, { closeoutMo: "" })]);
    expect(g).toHaveLength(1);
    expect(g[0].rows.map((r) => r.id)).toEqual([1, 2]);
  });

  it("holds each group's place in the order it arrived", () => {
    const g = groupCloseoutEntries([e(1), e(2, { soi: "S01263-1" }), e(3)]);
    expect(g.map((x) => x.rows.map((r) => r.id))).toEqual([[1, 3], [2]]);
  });

  it("reads a spelling or a case difference as the same thing", () => {
    expect(closeoutSameKey(e(1, { closeoutMo: "sf01/mo/16192-002" }))).toBe(closeoutSameKey(e(2)));
    expect(closeoutSameKey(e(1, { product: "tank" }))).toBe(closeoutSameKey(e(2)));
  });

  it("leaves a lone row as a group of one — an ordinary row", () => {
    const g = groupCloseoutEntries([e(1, { qty: 5 })]);
    expect(g).toHaveLength(1);
    expect(g[0].rows).toHaveLength(1);
    expect(g[0].qty).toBe(5);
  });
});

describe("the log's period", () => {
  const today = "2026-09-28";
  it("reads one day, a range either way round, or every day", () => {
    expect(parseCloseoutScope("2026-09-10", today)).toEqual({ kind: "day", iso: "2026-09-10" });
    expect(parseCloseoutScope("2026-09-28..2026-09-01", today)).toEqual({ kind: "range", from: "2026-09-01", to: "2026-09-28" });
    expect(parseCloseoutScope("2026-09-05..2026-09-05", today)).toEqual({ kind: "day", iso: "2026-09-05" });
    expect(parseCloseoutScope("all", today)).toEqual({ kind: "all" });
    expect(parseCloseoutScope("rubbish", today)).toEqual({ kind: "day", iso: today });
  });
  it("writes it back and labels it", () => {
    expect(closeoutScopeKey({ kind: "range", from: "2026-09-01", to: "2026-09-28" })).toBe("2026-09-01..2026-09-28");
    expect(singleDayOf("2026-09-01..2026-09-28")).toBeNull();
    expect(singleDayOf("2026-09-01")).toBe("2026-09-01");
    const now = new Date("2026-10-05T09:00:00Z");
    expect(closeoutScopeLabel("2026-09-01..2026-09-28", now)).toBe("from Tue 1 Sep to Mon 28 Sep");
    expect(closeoutScopeLabel("2026-09-01", now)).toBe("on Tue 1 Sep");
    // another year's days carry their year
    expect(closeoutScopeLabel("2025-12-31", now)).toBe("on Wed 31 Dec 2025");
    expect(closeoutScopeLabel("all")).toBe("");
  });
});

describe("closeoutItemTotals", () => {
  it("adds the quantity per product, closed and open apart, the line's own order first", () => {
    const rows = [
      { product: "Top Cover", qty: 5, done: true },
      { product: "Tank", qty: 3, done: false },
      { product: "Tank", qty: 7, done: true },
      { product: "Bracket", qty: 2, done: false },
      { product: "Mystery", qty: 9, done: false },
    ];
    expect(closeoutItemTotals(rows, ["Tank", "Top Cover"])).toEqual([
      { product: "Tank", qty: 10, rows: 2, doneQty: 7, openQty: 3 },
      { product: "Top Cover", qty: 5, rows: 1, doneQty: 5, openQty: 0 },
      { product: "Mystery", qty: 9, rows: 1, doneQty: 0, openQty: 9 },
      { product: "Bracket", qty: 2, rows: 1, doneQty: 0, openQty: 2 },
    ]);
  });

  it("keeps the card of the product filtered to when no row is left for it", () => {
    const rows = [{ product: "Tank", qty: 3, done: false }];
    const empty = { qty: 0, rows: 0, doneQty: 0, openQty: 0 };
    expect(closeoutItemTotals(rows, ["Fins", "Tank"], "Fins").map((t) => t.product)).toEqual(["Fins", "Tank"]);
    expect(closeoutItemTotals(rows, ["Tank"], "Fins")[1]).toEqual({ product: "Fins", ...empty });
    // a product with rows is counted once, and no filter adds no card
    expect(closeoutItemTotals(rows, ["Tank"], "Tank")).toHaveLength(1);
    expect(closeoutItemTotals(rows, ["Tank"])).toHaveLength(1);
  });
});

describe("closeoutRowBom — the BOM a close-out row is for", () => {
  it("takes the closing's own BOM first", () => {
    expect(closeoutRowBom("FB-051-12011E12M12", "12011e16m13", ["99999X"])).toEqual({ boms: ["12011E16M13"], via: "closing" });
  });
  it("then the SOI's order — not the part's drawing code in the FG-CODE", () => {
    expect(closeoutRowBom("FB-051-12011E12M12", null, ["12011E16M13"])).toEqual({ boms: ["12011E16M13"], via: "soi" });
  });
  it("lets the FG-CODE pick between an SOI's BOMs, and lists them when it cannot", () => {
    expect(closeoutRowBom("FB-022-14003E11M11", null, ["14003E11M11", "14004E11M11"])).toEqual({ boms: ["14003E11M11"], via: "soi" });
    expect(closeoutRowBom("FB-051-1X", null, ["14003E11M11", "14004E11M11"])).toEqual({ boms: ["14003E11M11", "14004E11M11"], via: "soi" });
  });
  it("labels several BOMs as one entry, none as empty", () => {
    expect(closeoutRowBomLabel({ boms: ["A1", "B2"], via: "soi" })).toBe("A1 / B2");
    expect(closeoutRowBomLabel({ boms: [], via: null })).toBe("");
  });
  it("falls back to the FG-CODE's suffix, and to nothing", () => {
    expect(closeoutRowBom("FB-022-14003E11M11", null, [])).toEqual({ boms: ["14003E11M11"], via: "fg" });
    expect(closeoutRowBom("", null, [])).toEqual({ boms: [], via: null });
  });
});

describe("cancelling a row", () => {
  it("reads both spellings of cancelled", () => {
    expect(isCancelledStatus(" Cancelled ")).toBe(true);
    expect(isCancelledStatus("canceled")).toBe(true);
    expect(isCancelledStatus("Done")).toBe(false);
    expect(isCancelledStatus(null)).toBe(false);
    expect(isOpenStatus(" MO To Be Close ")).toBe(true);
    expect(isOpenStatus("Pending")).toBe(false);
  });

  it("needs a note to cancel a row still open, but not to keep one cancelled or to move elsewhere", () => {
    expect(cancelsOpenRow("Cancelled", ["MO to be close"])).toBe(true);
    // a merged line: one of its rows is still open
    expect(cancelsOpenRow("Cancelled", ["Cancelled", "Done"])).toBe(true);
    expect(cancelsOpenRow("Cancelled", ["canceled"])).toBe(false);
    expect(cancelsOpenRow("Done", ["MO to be close"])).toBe(false);
    expect(cancelsOpenRow("MO to be close", ["Cancelled"])).toBe(false);
    // the screen's ✗ waits for a note, but a cancelled row can always be opened again
    expect(cancelLocked("MO to be close", 0)).toBe(true);
    expect(cancelLocked("MO to be close", 1)).toBe(false);
    expect(cancelLocked("Cancelled", 0)).toBe(false);
    // the log's own trail is not a reason: a row with only that stays locked
    const notes = [{ id: 1, auto: true }, { id: 2, auto: false }, { id: 3 }];
    expect(reasonNotes(notes).map((n) => n.id)).toEqual([2, 3]);
    expect(cancelLocked("MO to be close", reasonNotes([{ auto: true }]).length)).toBe(true);
  });
});

describe("splitRowsUnderParents", () => {
  const row = (id: number, splitFromId: number | null, over: Partial<CloseoutEntryView> = {}): CloseoutEntryView => ({
    id, dateISO: "2026-11-03", soi: "S01324-1", fgCode: "FB-058-12008E14M14", product: "Core Frame", closeoutMo: `SF01/MO/${id}`,
    qty: 1, status: "MO to be close", tone: "muted", done: false, doneAtISO: null, version: "", recordedBy: null, by: null, source: "manual", fgGuessed: false, mo: null, line: "TR", splitFromId, bom: { boms: [], via: null }, notes: [], ...over,
  });
  it("draws a split row right under the row it came from, in the siblings' own order", () => {
    // the sort put the children (newer ids) and another day's row between
    const rows = [row(7, 1), row(2, null), row(1, null), row(5, 1), row(9, 5)];
    expect(splitRowsUnderParents(rows).map((r) => r.id)).toEqual([2, 1, 7, 5, 9]);
  });
  it("leaves a split row where the sort put it when its parent is filtered off the screen", () => {
    const rows = [row(7, 1), row(2, null)];
    expect(splitRowsUnderParents(rows).map((r) => r.id)).toEqual([7, 2]);
    expect(splitRowsUnderParents([row(2, null), row(3, null)]).map((r) => r.id)).toEqual([2, 3]);
  });
});

describe("clusterBySoi", () => {
  const row = (id: number, soi: string | null, over: Partial<CloseoutEntryView> = {}): CloseoutEntryView => ({
    id, dateISO: "2026-11-21", soi, fgCode: "FB-058-12008E14M14", product: "Tank", closeoutMo: "",
    qty: 1, status: "MO to be close", tone: "muted", done: false, doneAtISO: null, version: "", recordedBy: null, by: null, source: "manual", fgGuessed: false, mo: null, line: "TR", splitFromId: null, bom: { boms: [], via: null }, notes: [], ...over,
  });
  it("draws the rows of one SOI under its first row, whatever their day or item", () => {
    const rows = [
      row(1, "S01189-1", { product: "Top Cover" }), row(2, "S01318-1"), row(3, " s01189-1 ", { product: "Cable Box", dateISO: "2026-11-19" }),
      row(4, null), row(5, "S01318-1"), row(6, "S01330-13"),
    ];
    expect(clusterBySoi(rows).map((r) => r.id)).toEqual([1, 3, 2, 5, 4, 6]);
  });
  it("leaves the order alone when no SOI repeats", () => {
    const rows = [row(2, "A"), row(1, null), row(3, "B"), row(4, null)];
    expect(clusterBySoi(rows).map((r) => r.id)).toEqual([2, 1, 3, 4]);
  });
});

describe("parseStoredCloseoutFilters", () => {
  const def = { ...EMPTY_CLOSEOUT_FILTERS, status: "MO to be close" };
  it("reopens on what was left, the defaults when nothing was", () => {
    expect(parseStoredCloseoutFilters(null, def)).toEqual(def);
    const left = { ...EMPTY_CLOSEOUT_FILTERS, q: "SOI-12", status: "", closed: "done" as const, line: "LV" };
    expect(parseStoredCloseoutFilters(JSON.stringify(left), def)).toEqual(left);
  });
  it("keeps 'any status' as a choice, not as missing", () => {
    expect(parseStoredCloseoutFilters(JSON.stringify({ ...def, status: "" }), def).status).toBe("");
  });
  it("falls back per filter on anything unreadable or unknown", () => {
    expect(parseStoredCloseoutFilters("{not json", def)).toEqual(def);
    expect(parseStoredCloseoutFilters("[1,2]", def)).toEqual(def);
    const p = parseStoredCloseoutFilters(JSON.stringify({ status: 5, mo: "weird", closed: "open", line: "XX", notes: "with" }), def);
    expect(p).toEqual({ ...def, closed: "open", notes: "with" });
    expect(parseStoredCloseoutFilters(JSON.stringify({ mo: "toString" }), def).mo).toBe("all");
  });
});

describe("moTypedNote", () => {
  it("says who typed, changed or emptied the MO, and nothing when it did not change", () => {
    expect(moTypedNote("Irfan", "", "sf01/mo/20434-010")).toBe("Irfan typed the MO SF01/MO/20434-010 by hand.");
    expect(moTypedNote("Irfan", "SF01/MO/1", "SF01/MO/2")).toBe("Irfan changed the MO by hand: SF01/MO/1 → SF01/MO/2.");
    expect(moTypedNote("Irfan", "SF01/MO/1", " ")).toBe("Irfan took the MO SF01/MO/1 off the row.");
    expect(moTypedNote("Irfan", "SF01/MO/1", " sf01/mo/1 ")).toBeNull();
    expect(moTypedNote(null, "", "SF01/MO/1")).toBe("Someone typed the MO SF01/MO/1 by hand.");
  });
});

describe("the Closing page lists what still waits", () => {
  const rows = [{ status: "MO to be close" }, { status: "Pending" }, { status: "Blocked" }, { status: "Cancelled" }, { status: "canceled" }];
  it("leaves the cancelled rows out until the Status filter names a status", () => {
    expect(visibleCloseoutEntries(rows, { status: "" }).map((r) => r.status)).toEqual(["MO to be close", "Pending", "Blocked"]);
    expect(visibleCloseoutEntries(rows, { status: "Cancelled" })).toEqual(rows);
  });

  it("lifts a Done status filter an older visit kept — the closed rows are the Daily log's", () => {
    expect(parseStoredCloseoutFilters(JSON.stringify({ status: "Done" }), EMPTY_CLOSEOUT_FILTERS).status).toBe("");
    expect(parseStoredCloseoutFilters(JSON.stringify({ status: "Blocked" }), EMPTY_CLOSEOUT_FILTERS).status).toBe("Blocked");
  });
});

