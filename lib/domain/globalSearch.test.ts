import { describe, expect, it } from "vitest";
import { matchBoms, matchMaterials, matchPages, RECENT_MAX, rankOrders, readRecent, searchHits, withRecent, type SearchCode, type SearchHit, type SearchMaterial, type SearchOrder, type SearchPage } from "./globalSearch";

const order = (mo: string, bom: string, over: Partial<SearchOrder> = {}): SearchOrder => ({ mo, bom, soi: null, customer: null, status: "open", line: "TR", ...over });

const ORDERS: SearchOrder[] = [
  order("SF01/MO/90004", "12011E13M12", { soi: "S01004", customer: "NG" }),
  order("SF01/MO/90001", "14003E11M11", { soi: "S01001", customer: "SEC" }),
  order("SF01/MO/90002", "14003E11M11", { soi: "S01002", customer: "SEC", status: "closed" }),
  order("SF01/MO/91001", "FG-LSS-1", { soi: "S02001", line: "LV" }),
];

const CODES: SearchCode[] = [
  { bom: "14003E11M11", line: "TR", status: "open", count: 40 },
  { bom: "14003E11M11", line: "TR", status: "closed", count: 160 },
  { bom: "12011E13M12", line: "TR", status: "open", count: 1 },
  { bom: "FG-LSS-1", line: "LV", status: "open", count: 1 },
];

describe("rankOrders", () => {
  it("finds nothing under two letters", () => {
    expect(rankOrders(ORDERS, "9")).toEqual([]);
    expect(rankOrders(ORDERS, "  ")).toEqual([]);
  });

  it("reads MO, SOI, BOM and customer, whatever the case", () => {
    expect(rankOrders(ORDERS, "s01004").map((o) => o.mo)).toEqual(["SF01/MO/90004"]);
    expect(rankOrders(ORDERS, "sec").map((o) => o.mo)).toEqual(["SF01/MO/90001", "SF01/MO/90002"]);
    expect(rankOrders(ORDERS, "lss").map((o) => o.mo)).toEqual(["SF01/MO/91001"]);
  });

  it("puts the exact match first, then a start, then the rest; open before closed", () => {
    const rows = [order("AB10", "X1", { status: "closed" }), order("AB1", "X1"), order("ZAB1", "X1"), order("AB12", "X1")];
    expect(rankOrders(rows, "ab1").map((o) => o.mo)).toEqual(["AB1", "AB12", "AB10", "ZAB1"]);
  });

  it("keeps to its limit", () => {
    expect(rankOrders(ORDERS, "sf01", 2)).toHaveLength(2);
  });
});

describe("matchBoms", () => {
  it("lists a code once per line with all its orders, open ones counted", () => {
    expect(matchBoms(CODES, "14003")).toEqual([{ bom: "14003E11M11", line: "TR", orders: 200, open: 40 }]);
  });

  it("lists nothing for a text no code holds, or too short a one", () => {
    expect(matchBoms(CODES, "90004")).toEqual([]);
    expect(matchBoms(CODES, "1")).toEqual([]);
  });

  it("puts the code that starts with the text before one that only holds it", () => {
    expect(matchBoms(CODES, "e1").map((c) => c.bom)).toEqual(["14003E11M11", "12011E13M12"]);
    expect(matchBoms([...CODES, { bom: "E1-X", line: "TR", status: "open", count: 1 }], "e1")[0].bom).toBe("E1-X");
  });
});

describe("matchPages", () => {
  const PAGES: SearchPage[] = [
    { href: "/tracker", label: "Plan Tracker", group: "Plan Tracker" },
    { href: "/closeout", label: "Close-out log", group: "Plan Tracker" },
    { href: "/dashboards/closeout", label: "Close-out", group: "Dashboards" },
    { href: "/closeout", label: "Close-out log" },
  ];

  it("wants every word, in the name or its place in the bar", () => {
    expect(matchPages(PAGES, "close-out dash").map((p) => p.href)).toEqual(["/dashboards/closeout"]);
    expect(matchPages(PAGES, "plan").map((p) => p.href)).toEqual(["/tracker", "/closeout"]);
  });

  it("lists an address once and nothing for no text", () => {
    expect(matchPages(PAGES, "close-out").map((p) => p.href)).toEqual(["/closeout", "/dashboards/closeout"]);
    expect(matchPages(PAGES, " ")).toEqual([]);
  });
});

describe("searchHits", () => {
  it("lists pages, then codes, then orders, each with its link", () => {
    const hits = searchHits([{ href: "/tracker", label: "Plan Tracker" }], ORDERS, CODES, "14003");
    expect(hits.map((h) => h.kind)).toEqual(["bom", "order", "order"]);
    expect(hits[0]).toMatchObject({ title: "14003E11M11", href: "/trace?bom=14003E11M11&line=TR", sub: "Transformers · 200 orders · 40 open" });
    expect(hits[1]).toMatchObject({ title: "SF01/MO/90001", href: "/trace?mo=SF01%2FMO%2F90001", sub: "14003E11M11 · S01001 · SEC" });
    expect(hits[2].sub).toBe("14003E11M11 · S01002 · SEC · closed");
  });

  it("finds a page by its name", () => {
    expect(searchHits([{ href: "/tracker", label: "Plan Tracker" }], [], [], "track").map((h) => h.href)).toEqual(["/tracker"]);
  });
});

const MATERIALS: SearchMaterial[] = [
  { code: "T-SSS-5MM", name: "", entries: 2 },
  { code: "T-SSS-5MM", name: "Steel sheet 5 mm", entries: 10 },
  { code: "C-SAB-65X65", name: "Angle bar 65x65", entries: 3 },
  { code: "C-SHR-003", name: "Hot rolled sheet 3 mm", entries: 0 },
];

describe("matchMaterials", () => {
  it("reads the code and every word of the name, a code once", () => {
    expect(matchMaterials(MATERIALS, "sss")).toEqual([{ code: "T-SSS-5MM", name: "Steel sheet 5 mm", entries: 12 }]);
    expect(matchMaterials(MATERIALS, "sheet 3").map((m) => m.code)).toEqual(["C-SHR-003"]);
    expect(matchMaterials(MATERIALS, "sheet").map((m) => m.code)).toEqual(["T-SSS-5MM", "C-SHR-003"]);
  });

  it("puts a code that starts with the text first and finds nothing for a short one", () => {
    expect(matchMaterials(MATERIALS, "c-s").map((m) => m.code)).toEqual(["C-SAB-65X65", "C-SHR-003"]);
    expect(matchMaterials(MATERIALS, "c")).toEqual([]);
  });
});

describe("searchHits — where a line opens", () => {
  const can = { tracker: ["TR"] as const, material: true };

  it("opens an order on its Plan Tracker, searched for it, with the trace and the material beside", () => {
    const [open, closed] = searchHits([], ORDERS, [], "s0100", [], can).filter((h) => h.title !== "SF01/MO/90004");
    expect(open).toMatchObject({ to: "tracker", href: "/tracker?view=monthly&line=TR", find: { line: "TR", text: "SF01/MO/90001", closed: false } });
    expect(open.also.map((t) => t.to)).toEqual(["trace", "material"]);
    expect(open.also[1].href).toBe("/material?q=SF01%2FMO%2F90001&line=TR");
    expect(closed.find).toMatchObject({ closed: true });
  });

  it("keeps the trace for a line whose tracker the account does not see", () => {
    const [lv] = searchHits([], ORDERS, [], "lss", [], can);
    expect(lv).toMatchObject({ to: "trace", href: "/trace?mo=SF01%2FMO%2F91001", also: [] });
  });

  it("offers no trace to an account the Trace is switched off for — and drops a result with nowhere to open", () => {
    const [open] = searchHits([], ORDERS, [], "s01001", [], { ...can, trace: false });
    expect(open.also.map((t) => t.to)).toEqual(["material"]);
    // the LV order: no LV tracker, no trace, no material — nothing to open
    expect(searchHits([], ORDERS, [], "lss", [], { ...can, trace: false })).toEqual([]);
  });

  it("opens a code on the tracker too — its open orders, the closed ones only when none is open", () => {
    const [code] = searchHits([], [], CODES, "14003", [], can);
    expect(code).toMatchObject({ to: "tracker", find: { line: "TR", text: "14003E11M11", closed: false } });
    expect(searchHits([], [], [{ bom: "OLD-1", line: "TR", status: "closed", count: 2 }], "old", [], can)[0].find).toMatchObject({ closed: true });
    expect(code.also.map((t) => t.to)).toEqual(["trace", "material"]);
  });

  it("opens a material on its entries — only for an account that sees the Material tab", () => {
    const [m] = searchHits([], [], [], "sss", MATERIALS, can);
    expect(m).toMatchObject({ kind: "material", to: "material", href: "/material?q=T-SSS-5MM&line=TR", sub: "Steel sheet 5 mm · 12 entries", also: [] });
    expect(searchHits([], [], [], "sss", MATERIALS, {})).toEqual([]);
    // no entry took it: nothing to open
    expect(searchHits([], [], [], "shr", MATERIALS, { material: true })).toEqual([]);
  });
});

describe("recent results", () => {
  const h = (key: string): SearchHit => ({ kind: "order", key, title: key, sub: "", to: "trace", href: `/trace?mo=${key}`, also: [] });

  it("puts the one just opened first, each once, up to its limit", () => {
    expect(withRecent([h("a"), h("b")], h("b")).map((x) => x.key)).toEqual(["b", "a"]);
    expect(withRecent(Array.from({ length: 9 }, (_, i) => h(`k${i}`)), h("new"))).toHaveLength(RECENT_MAX);
  });

  it("reads back only results with an in-app address", () => {
    expect(readRecent(JSON.stringify([h("a")]))).toEqual([h("a")]);
    expect(readRecent(JSON.stringify([{ ...h("a"), to: "constructor" }, { ...h("a"), href: "//evil.example" }, { ...h("b"), href: "https://evil.example" }, { ...h("c"), also: [{ to: "trace", href: "javascript:alert(1)" }] }, { title: 1 }]))).toEqual([]);
    expect(readRecent("not json")).toEqual([]);
    expect(readRecent(null)).toEqual([]);
  });
});
