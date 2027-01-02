import { describe, expect, it } from "vitest";
import { bare, besideOf, homeOf, keptHref, lookOf, onDayOf, stepsOf, thingOf, withLook } from "./panel";

const order = "/trace?mo=PF01%2FMO%2F1&line=TR";

describe("ADR 0145: what opens beside a page", () => {
  it("knows each kind of thing by its address", () => {
    const kinds = [order, "/trace?bom=B1&line=TR", "/orders?line=TR&view=station&at=Painting", "/orders?type=TR|300 kVA", "/today?open=m:Saw", "/reports/production?fig=TANK", "/records?day=2026-01-02&output=Cutting&lineOf=MB"].map((h) => thingOf(h)?.kind);
    expect(kinds).toEqual(["order", "order", "station", "type", "machine", "figure", "rows"]);
  });
  it("leaves pages, lists, the parts map and other sites as pages", () => {
    for (const h of ["/orders", "/orders?view=order", "/plans", "/records?day=2026-01-02", "/records?view=stops&q=Saw", "/trace?bom=B1&show=map", "/reports/production", "//evil.example/trace?mo=1", "https://evil.example/trace?mo=1", "/\\evil.example/trace?mo=1", "javascript:alert(1)"]) expect(thingOf(h), h).toBeNull();
  });
  it("is the same order whatever the day or the case, and opens nothing on its own page", () => {
    expect(thingOf("/trace?mo=pf01/mo/1&day=2026-01-02")?.key).toBe(thingOf(order)?.key);
    expect(besideOf(order, "/trace?mo=PF01/MO/1&day=2026-01-02")).toBeNull();
    expect(besideOf(order, "/trace?mo=PF01/MO/2")?.kind).toBe("order");
    expect(besideOf("/records", "/records?q=Saw")).toBeNull();
    expect(besideOf("/today?view=machines", "/today?view=machines&open=m:Saw")).toBeNull();
    expect(besideOf("/today", "/today?view=machines&open=m:Saw")).toMatchObject({ kind: "machine" });
    expect(besideOf("/orders?view=station", "/orders?line=TR&view=station&at=Painting")).toBeNull();
  });
  it("stands in the page's address and comes out of it whole", () => {
    const at = withLook("/orders", "?view=order&line=TR", order);
    expect(lookOf(at.slice(at.indexOf("?")))).toEqual({ href: order, thing: thingOf(order) });
    expect(bare(at)).toBe("/orders?view=order&line=TR");
    expect(withLook("/orders", "?look=x", null)).toBe("/orders");
    expect(lookOf("?look=https://evil.example/trace?mo=1")).toBeNull();
    // a thing opened from another thing holds one address, not a chain of them
    expect(withLook("/orders", "", `${order}&look=x`)).toBe(withLook("/orders", "", order));
  });
  it("follows the page's day unless the address names its own", () => {
    expect(onDayOf("/trace?mo=1", "?day=2026-01-02&shift=day")).toBe("/trace?mo=1&day=2026-01-02&shift=day");
    expect(onDayOf("/trace?mo=1&day=2026-01-05", "?day=2026-01-02")).toBe("/trace?mo=1&day=2026-01-05");
  });
  it("keeps no day that is the page's own, so the panel follows the page; a figure's and its rows' day is theirs", () => {
    expect(keptHref("/trace?mo=1&day=2026-01-02", "?day=2026-01-02")).toBe("/trace?mo=1");
    expect(keptHref("/trace?mo=1&day=2026-01-05", "?day=2026-01-02")).toBe("/trace?mo=1&day=2026-01-05");
    expect(keptHref("/records?day=2026-01-02&q=Saw", "?day=2026-01-02")).toBe("/records?day=2026-01-02&q=Saw");
  });
  it("knows a machine's line of the report", () => {
    expect(thingOf("/reports/production?mc=Cutting&day=2026-01-02&page=records")?.kind).toBe("figure");
    expect(thingOf("/reports/production?mc=&fig=&page=mtr")).toBeNull();
  });
  it("opens the order itself for a link that searches Orders for it", () => {
    expect(homeOf("/orders/find?mo=1&line=LV")).toBe("/trace?mo=1&line=LV");
    expect(homeOf("/orders/find?soi=S1")).toBe("/orders/find?soi=S1");
  });
  it("steps over the list's things of the same kind, each once", () => {
    expect(stepsOf(["/trace?mo=1", "/trace?mo=1&day=2026-01-02", "/plans", "/today?open=m:Saw", "/trace?mo=2"], thingOf("/trace?mo=2")!).map((s) => s.href)).toEqual(["/trace?mo=1", "/trace?mo=2"]);
  });
});
