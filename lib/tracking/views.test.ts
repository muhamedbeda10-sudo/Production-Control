import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { ENG, type TrackInputs } from "./engine";
import { linkNote } from "./notes";
import { planTable } from "./plans";
import { VIEW, VIEWS, dayLabel, detailsIndex, isoOf, parseAt, parseCell, searchViews, serialOf, shiftOf, viewCards, viewRows } from "./views";

// The report's screens read off the engine's result of Tue 08-12-2026 (the fixture the engine tests pin).
const fixture = JSON.parse(gunzipSync(readFileSync(new URL("../../tests/fixtures/tracking/inputs-2026-12-09.json.gz", import.meta.url))).toString("utf8")) as TrackInputs;
const out = ENG.computeAll(fixture);

describe("report cells", () => {
  it("a sheet link opens its block on its view (sheet rows less 4)", () => {
    expect(parseCell('=HYPERLINK("#gid=900119&range=B4:L76","21 units + 54 pcs")')).toEqual({ text: "21 units + 54 pcs", num: true, link: { view: "sources", gid: 900119, from: 0, to: 72 } });
    expect(parseCell('=HYPERLINK("#gid=900118&range=B87:L97","PF01/MO/48676")').link).toEqual({ view: "details", gid: 900118, from: 83, to: 93 });
    expect(parseCell('=HYPERLINK("#gid=900117&range=B53:L70","2 pcs")').link?.view).toBe("pieces");
    // a plan tab's done cell shows a bare number
    expect(parseCell('=HYPERLINK("#gid=900118&range=B3991:L3991",2000)')).toMatchObject({ text: "2,000", num: true, link: { view: "details", from: 3987 } });
    // a quote inside the text
    expect(parseCell('=HYPERLINK("#gid=900119&range=B4:L5","say ""hi""")').text).toBe('say "hi"');
    // a link to another tab is its text only
    expect(parseCell('=HYPERLINK("#gid=1&range=B4:L5","x")')).toEqual({ text: "x", num: false, link: null });
  });

  it("numbers read as the sheet shows them", () => {
    expect(parseCell(12000).text).toBe("12,000");
    expect(parseCell(0.6704).text).toBe("67%");
    expect(parseCell("").text).toBe("");
    expect(parseCell("36%").num).toBe(true);
    expect(parseCell(908513006).text).toBe("908513006");
  });

  it("the day in the address and the engine's serial agree", () => {
    expect(serialOf("2026-12-08")).toBe(46364);
    expect(isoOf(46364)).toBe("2026-12-08");
    expect(dayLabel(46364)).toBe("Tue 08-12-2026");
    expect(serialOf("08-12-2026")).toBeNull();
    expect(shiftOf("night").engine).toBe("Shift: Night");
    expect(shiftOf("nonsense").engine).toBe("Shift: Day + Night");
    expect(parseAt("4-76")).toEqual({ from: 4, to: 76 });
    expect(parseAt("9-3")).toBeNull();
  });
});

describe("report views", () => {
  it("every view but the Dashboard and Search has rows that day", () => {
    for (const v of VIEWS.filter((x) => x.cols > 0)) expect(viewRows(out, v.id, fixture).rows.length, v.id).toBeGreaterThan(0);
  });

  it("Attendance: the day's rows per shift; present = the Dashboard's workers present", () => {
    const { rows, top } = viewRows(out, "attendance", fixture);
    expect(top).toBe("170 present");
    expect(rows.filter((r) => r[0] === "S").map((r) => String(r[1]).split("  ·  ")[0])).toEqual(["DAY SHIFT", "NIGHT SHIFT"]);
    const night = viewRows(out, "attendance", { ...fixture, shift: "Shift: Night" }).rows;
    expect(night.filter((r) => r[0] === "S")).toHaveLength(1);
  });

  it("Daily Report: departments and attendance apart, each table under its own title", () => {
    const def = VIEW.daily, { rows } = viewRows(out, "daily");
    const [left, right] = def.parts!.map((part) => viewCards(def, rows, { part }));
    expect(left.map((c) => c.title?.[0].text)).toEqual(["TRANSFORMERS  ·  DEPARTMENTS", "LV PANELS  ·  DEPARTMENTS", "METER BOXES  ·  DEPARTMENTS"]);
    expect(right.map((c) => c.title?.[0].text)).toEqual(["ATTENDANCE  ·  TR", "ATTENDANCE  ·  LV / MB"]);
    // TX Cutting, Core Frame: the sheet's figure, linked to its Sources block
    const cut = left[0].rows.find((r) => r.cells[0].text === "Cutting")!;
    expect(cut.cells[1]).toMatchObject({ text: "21 units + 54 pcs", link: { view: "sources" } });
    // the attendance rows that share a tag with a meter-box section stay records; the totals are totals
    const lv = right[1].rows;
    expect(lv.find((r) => r.cells[0].text === "USS/MB Painting")?.kind).toBe("row");
    expect(lv.filter((r) => r.kind === "total").map((r) => r.cells[1].text)).toEqual(["96"]);
  });

  it("Sources: one card per block, titled with what it shows", () => {
    const cards = viewCards(VIEW.sources, viewRows(out, "sources").rows);
    expect(cards.length).toBe(56);
    expect(cards[0].title?.map((c) => c.text).filter(Boolean)).toEqual(["CORE FRAME  ·  TX  ·  Cutting = Bending  ·  Tue 08-12-2026  ·  Day + Night", "Shown: 21 units + 54 pcs"]);
  });

  it("Details: one line per MO, its rows its block", () => {
    const rows = viewRows(out, "details").rows, list = detailsIndex(rows);
    expect(list.length).toBe(169);
    const mo = list.find((m) => m.mo === "PF01/MO/48034-001")!;
    expect(mo).toMatchObject({ soi: "S01335-2", fg: "TX-14004E17M15", status: "Delayed", qty: "1" });
    expect(rows[mo.from][0]).toBe("M");
    expect(["M", "S", "E", undefined]).toContain(rows[mo.to + 1]?.[0]);
  });

  it("search finds an MO on every view it is on", () => {
    const g = searchViews(out, "48034-001");
    expect(g.map((x) => x.view)).toEqual(expect.arrayContaining(["sources", "details", "delayed", "mtr"]));
    expect(searchViews(out, "   ")).toEqual([]);
  });
});

describe("report popups (the sheet's cell notes)", () => {
  it("a Sources block and an MO, as the sheet writes them", () => {
    const src = out.src.rows, det = out.det.rows;
    const s = linkNote(900119, 0, src, det);
    expect(s.split("\n").slice(0, 4)).toEqual(["📍 CORE FRAME  ·  TX  ·  Cutting = Bending", "📅 Tue 08-12-2026  ·  Day + Night", "━━━━━━━━━━━━━━━━━━━━", "✅ 21 units + 54 pcs"]);
    const mo = detailsIndex(det).find((m) => m.mo === "PF01/MO/48034-001")!;
    // a component's cell gives its MO's card
    expect(linkNote(900118, mo.from + 3, src, det)).toBe(linkNote(900118, mo.from, src, det));
    expect(linkNote(900118, mo.from, src, det)).toContain("•  Top Cover:  Cut 1/1 ✔   Bend 1/1 ✔   Weld 1/1 ✔   Paint 0/1   Deliv 0/1");
    expect(linkNote(900117, 5, src, det)).toBe("");
  });
});

describe("plan tabs (the sheet's TX / MB / LV Plan)", () => {
  const inp = fixture;
  it("every order with the engine's numbers, totals as the Dashboard", () => {
    const tx = planTable(inp, out, "TX"), mb = planTable(inp, out, "MB"), lv = planTable(inp, out, "LV");
    expect([tx.rows.length, mb.rows.length, lv.rows.length]).toEqual([136, 6, 27]);
    expect(tx.sumTot.slice(0, 3)).toEqual([1359, 796, 563]);
    expect(mb.total?.slice(8, 11)).toEqual([12000, 647, 11353]);
    const r = tx.rows[0];
    expect(parseCell(r[tx.mo])).toMatchObject({ text: "PF01/MO/49333", link: { view: "details" } });
    expect(r[6]).toBe("FG-12015E13M15"); // FG with its model's E..M (fgFormats_)
    expect(r[1]).toBe("Finished");
    expect(mb.sub?.[0]).toEqual(["T", "SUB-ITEMS PER MO"]);
  });
});
