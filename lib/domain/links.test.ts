import { describe, it, expect } from "vitest";
import { handoverHref, machineHref, orderHref, planHistoryHref, planHref, planKeyOf, plansHref, orderLanding, ordersAddress, trackerFindHref, trackerHref, traceHref } from "./links";

describe("trackerHref", () => {
  it("sends a weekly reader back to the WEEKLY table, not the monthly one", () => {
    expect(trackerHref(30, "weekly")).toBe("/plans?view=week&plan=30");
  });

  it("opens the orders for a plan with no view: only the weekly plan has a number", () => {
    expect(trackerHref(30)).toBe("/orders");
  });

  it("drops a missing or zero plan (plan 0 is the setup-balances bucket)", () => {
    expect(trackerHref()).toBe("/orders");
    expect(trackerHref(0)).toBe("/orders");
    expect(trackerHref(0, "weekly")).toBe("/plans?view=week");
  });

  it("names the line on a link to the orders", () => {
    expect(trackerHref(0, "monthly", "TR")).toBe("/orders?line=TR");
    expect(trackerHref(0, "monthly")).toBe("/orders");
  });

  it("ignores an unknown view rather than passing it through", () => {
    expect(trackerHref(30, "quarterly")).toBe("/orders");
  });
});

describe("traceHref", () => {
  it("links a BOM and remembers the weekly origin", () => {
    expect(traceHref({ bom: "B-4411" }, 30, "weekly")).toBe("/trace?bom=B-4411&plan=30&view=weekly");
  });

  it("links an MO", () => {
    expect(traceHref({ mo: "MO-8010" })).toBe("/trace?mo=MO-8010");
  });

  it("prefers the MO when both are given — it is the narrower scope", () => {
    expect(traceHref({ mo: "MO-8010", bom: "B-4411" })).toBe("/trace?mo=MO-8010");
  });

  it("falls back to the BOM when the MO is null or empty", () => {
    expect(traceHref({ mo: null, bom: "B-4411" })).toBe("/trace?bom=B-4411");
    expect(traceHref({ mo: "", bom: "B-4411" })).toBe("/trace?bom=B-4411");
  });

  it("escapes codes that are not URL-safe", () => {
    // slashes and spaces appear in real BOM codes and must not split the query
    expect(traceHref({ bom: "SAD 09/12" })).toBe("/trace?bom=SAD+09%2F12");
  });
});

describe("links that name the product line", () => {
  it("names the line on a tracker link, after the plan and view", () => {
    expect(trackerHref(0, undefined, "LV")).toBe("/orders?line=LV");
    expect(trackerHref(30, "weekly", "TR")).toBe("/plans?view=week&plan=30&line=TR");
    expect(trackerHref(30, "weekly")).toBe("/plans?view=week&plan=30");
  });

  it("names the line on a trace link when given, and leaves it out otherwise", () => {
    expect(traceHref({ mo: "SF01/MO/1", line: "LV" })).toBe("/trace?mo=SF01%2FMO%2F1&line=LV");
    expect(traceHref({ bom: "B 1", line: "TR" }, 30, "weekly")).toBe("/trace?bom=B+1&plan=30&view=weekly&line=TR");
    expect(traceHref({ mo: "SF01/MO/1" })).toBe("/trace?mo=SF01%2FMO%2F1");
  });
});


describe("orderHref", () => {
  it("opens an order or a code on the Plan Tracker, not on its trace", () => {
    expect(orderHref({ mo: "SF01/MO/1", line: "LV" })).toBe("/orders/find?mo=SF01%2FMO%2F1&line=LV");
    expect(orderHref({ bom: "SAD 09/12", line: "TR" })).toBe("/orders/find?bom=SAD+09%2F12&line=TR");
  });

  it("opens a sales order's orders by its SOI — the MO, then the BOM, come first", () => {
    expect(orderHref({ soi: "SOI-2291", line: "TR" })).toBe("/orders/find?soi=SOI-2291&line=TR");
    expect(orderHref({ bom: "B-1", soi: "SOI-2291" })).toBe("/orders/find?bom=B-1");
    expect(orderHref({ mo: "MO-1", soi: "SOI-2291" })).toBe("/orders/find?mo=MO-1");
  });

  it("prefers the MO when both are given, and names no line it was not given", () => {
    expect(orderHref({ mo: "MO-8010", bom: "B-4411" })).toBe("/orders/find?mo=MO-8010");
    expect(orderHref({ mo: null, bom: "B-4411" })).toBe("/orders/find?bom=B-4411");
  });
});

describe("orderLanding", () => {
  const mo = { mo: "MO-1", bom: "", line: "TR" as const };
  const bom = { mo: "", bom: "B-1", line: "LV" as const };

  it("searches the tracker for an open order, the closed ones left out", () => {
    expect(orderLanding(mo, { orders: 1, open: 1 }, true)).toEqual({ to: "tracker", line: "TR", text: "MO-1", closed: false });
  });

  it("asks for the closed orders when the order is closed, or the code has none open", () => {
    expect(orderLanding(mo, { orders: 1, open: 0 }, true)).toMatchObject({ to: "tracker", closed: true });
    expect(orderLanding(bom, { orders: 4, open: 0 }, true)).toEqual({ to: "tracker", line: "LV", text: "B-1", closed: true });
    expect(orderLanding(bom, { orders: 4, open: 1 }, true)).toMatchObject({ closed: false });
  });

  it("searches the tracker for an SOI; with no order of it the search says so, and without the tracker one of its orders is traced", () => {
    const soi = { mo: "", bom: "", soi: "SOI-9", soiMo: "MO-7", line: "TR" as const };
    expect(orderLanding(soi, { orders: 3, open: 2 }, true)).toEqual({ to: "tracker", line: "TR", text: "SOI-9", closed: false });
    expect(orderLanding(soi, { orders: 3, open: 0 }, true)).toMatchObject({ to: "tracker", closed: true });
    expect(orderLanding(soi, { orders: 3, open: 2 }, false)).toEqual({ to: "trace", href: "/trace?mo=MO-7&line=TR" });
    expect(orderLanding({ ...soi, soiMo: undefined }, { orders: 0, open: 0 }, true)).toEqual({ to: "tracker", line: "TR", text: "SOI-9", closed: false });
  });

  it("falls back to the trace for what the tracker has no row of", () => {
    expect(orderLanding(mo, { orders: 0, open: 0 }, true)).toEqual({ to: "trace", href: "/trace?mo=MO-1&line=TR" });
    expect(orderLanding(bom, { orders: 0, open: 0 }, true)).toEqual({ to: "trace", href: "/trace?bom=B-1&line=LV" });
  });

  it("keeps an account that does not see the tracker on the trace", () => {
    expect(orderLanding(mo, { orders: 1, open: 1 }, false)).toEqual({ to: "trace", href: "/trace?mo=MO-1&line=TR" });
  });
});

describe("ADR 0137: the older words of an /orders address", () => {
  it("reads them in today's, on the list of orders", () => {
    expect(ordersAddress({ line: "TR", q: "14003" })).toBe("/orders?line=TR&find=14003&view=order");
    expect(ordersAddress({ line: "LV", late: "1", status: "" })).toBe("/orders?line=LV&only=late&view=order");
    expect(ordersAddress({ nomap: "1" })).toBe("/orders?only=nomap&view=order");
    expect(ordersAddress({ line: "MB", family: "MB" })).toBe("/orders?line=MB");
    expect(ordersAddress({ by: "bom", day: "2026-12-08" })).toBe("/orders?by=bom&day=2026-12-08&view=order");
    // a report's links: every order of the line, a plan month, the closed ones
    expect(ordersAddress({ line: "TR", status: "all", closed: "1" })).toBe("/orders?line=TR&status=all&closed=1&view=order");
    expect(ordersAddress({ line: "LV", month: "December", status: "" })).toBe("/orders?line=LV&month=December&view=order");
    expect(ordersAddress({ nowhy: "1" })).toBe("/orders?only=unsaid&view=order");
    expect(ordersAddress({ view: "delays", q: "77" })).toBe("/orders?view=delays&find=77");
  });
  it("leaves today's words alone, what the search opens among them", () => {
    for (const sp of [{}, { view: "delays" }, { view: "order", by: "bom", find: "x", only: "late" }]) expect(ordersAddress(sp)).toBeNull();
    const to = trackerFindHref("TR", "SF01/MO/1", true);
    expect(to).toBe("/orders?line=TR&view=order&find=SF01%2FMO%2F1&status=all&closed=1");
    expect(ordersAddress(Object.fromEntries(new URL(to, "http://a").searchParams))).toBeNull();
  });
});

describe("the plans have a page of their own (#1325)", () => {
  it("sends the week and the plans on, with the words they had", () => {
    expect(ordersAddress({ line: "TR", view: "week", plan: "50" })).toBe("/plans?view=week&line=TR&plan=50");
    expect(ordersAddress({ view: "plans", month: "December 2026", rows: "1" })).toBe("/plans?view=all&month=December+2026&rows=1");
    expect(plansHref()).toBe("/plans");
    expect(plansHref("plan", "MB")).toBe("/plans?line=MB");
    expect(plansHref("month")).toBe("/plans?view=month");
    expect(plansHref("all", "MB")).toBe("/plans?view=all&line=MB");
  });
});

describe("the handover's lists and the stations inside Orders (ADR 0141)", () => {
  it("names each list, the first with no step", () => {
    expect(handoverHref()).toBe("/orders?view=handover");
    expect(handoverHref("mtr")).toBe("/orders?view=handover&step=mtr");
  });
  it("leaves the handover's own search alone, sends a station to its list and a list's filter to all the orders", () => {
    expect(ordersAddress({ view: "handover", q: "x" })).toBeNull();
    expect(ordersAddress({ at: "Welding", line: "TR" })).toBe("/orders?at=Welding&line=TR&view=station");
    expect(ordersAddress({ line: "TR", only: "late" })).toBe("/orders?line=TR&only=late&view=order");
    expect(ordersAddress({ line: "TR", type: "TR|500 kVA", open: "soon" })).toBeNull();
  });
});

describe("the chain's two ends (#1400)", () => {
  const of = (href: string) => Object.fromEntries(new URL(href, "http://x").searchParams);
  it("a machine opens its own day, a plan opens by the key the plans' history gives it", () => {
    expect(of(machineHref("P&S 1", "2026-12-26"))).toEqual({ view: "machines", day: "2026-12-26", open: "m:P&S 1" });
    expect(of(planHref("TR", "December 2026"))).toEqual({ line: "TR", month: "December 2026" });
    expect(of(planHistoryHref("TR", "December 2026"))).toEqual({ view: "all", month: "December 2026", plan: planKeyOf("TR", "December 2026") });
  });
});
