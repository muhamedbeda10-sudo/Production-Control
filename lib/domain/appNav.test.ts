import { describe, expect, it } from "vitest";
import { appNav, navHere, type NavAccess, type NavLocation } from "./appNav";
import { matchPages } from "./globalSearch";

const owner: NavAccess = { canSee: () => true, isAdmin: true, isOwner: true };
const at = (pathname: string, search = ""): NavLocation => ({ pathname, search });
const hiding = (...hidden: string[]): NavAccess["canSee"] => (href) => !hidden.includes(href);
const labels = (ps: { label: string }[]) => ps.map((p) => p.label);

describe("ADR 0130, 0141: the pages and Setup", () => {
  it("offers the owner its pages in the day's order, and Setup's five", () => {
    const nav = appNav(owner, at("/today"));
    expect(labels(nav.pages)).toEqual(["Today", "Orders", "Plans", "Report"]);
    expect(labels(nav.setup)).toEqual(["Parts maps", "Factory settings", "Forms", "Users", "Change history"]);
  });

  it("ADR 0110: no way to the cutting planner, a separate application", () => {
    expect(appNav(owner, at("/today")).search.filter((p) => /planner|planning/i.test(`${p.label} ${p.href}`))).toEqual([]);
  });

  it("offers only what the account sees; Users the owner's, Change history an admin's", () => {
    expect(labels(appNav({ ...owner, canSee: hiding("/handover", "/records", "/shifts") }, at("/today")).pages)).toEqual(["Today", "Orders", "Plans", "Report"]);
    expect(labels(appNav({ ...owner, isOwner: false }, at("/today")).setup)).toEqual(["Parts maps", "Factory settings", "Forms", "Change history"]);
    expect(labels(appNav({ canSee: () => true, isAdmin: false, isOwner: false }, at("/today")).setup)).toEqual(["Parts maps", "Factory settings", "Forms"]);
  });

  it("opens Today on the first of its parts the account sees: the machines, the rows, the attendance", () => {
    const first = (...hidden: string[]) => appNav({ ...owner, canSee: hiding(...hidden) }, at("/orders")).pages[0];
    expect(first()).toMatchObject({ label: "Today", href: "/today" });
    expect(first("/today")).toMatchObject({ label: "Today", href: "/records" });
    expect(first("/today", "/records")).toMatchObject({ label: "Today", href: "/records?view=attendance" });
    expect(first("/today", "/records", "/shifts").label).toBe("Orders");
    expect(appNav({ ...owner, canSee: hiding("/shifts") }, at("/today")).search.map((p) => p.href)).not.toContain("/records?view=attendance");
  });

  it("opens Orders with any one line the account sees, or the handover alone", () => {
    expect(appNav({ ...owner, canSee: hiding("/orders", "/orders?line=TR") }, at("/today")).pages[1]).toMatchObject({ label: "Orders", href: "/orders" });
    expect(appNav({ ...owner, canSee: hiding("/orders", ...["TR", "LV", "MB"].map((l) => `/orders?line=${l}`)) }, at("/today")).pages[1]).toMatchObject({ label: "Orders", href: "/orders?view=handover" });
  });

  it("lights the page an address is of, whichever of its faces it opens", () => {
    const here = (l: NavLocation) => navHere(appNav(owner, l))?.label ?? null;
    expect(here(at("/orders"))).toBe("Orders");
    expect(here(at("/plans", "view=week"))).toBe("Plans");
    expect(here(at("/trace", "mo=PF01/MO/1"))).toBe("Orders");
    expect(here(at("/records", "view=stops"))).toBe("Today");
    expect(here(at("/orders", "view=handover&step=mtr"))).toBe("Orders");
    expect(here(at("/reports/checks"))).toBe("Report");
    expect(here(at("/admin/library"))).toBe("Parts maps");
    expect(here(at("/admin/library", "table=targets"))).toBe("Factory settings");
    expect(here(at("/admin/library", "table=forms"))).toBe("Forms");
    expect(here(at("/profile"))).toBeNull();
  });
});

describe("the search by a screen's name, the old ones too", () => {
  const first = (q: string) => matchPages(appNav(owner, at("/today")).search, q)[0]?.href;
  it("finds each face by its own name", () => {
    expect(first("weekly")).toBe("/plans?view=week");
    expect(first("machine stops")).toBe("/records?view=stops");
    expect(first("closed on")).toBe("/orders?view=handover&step=closed");
    expect(first("outside")).toBe("/today?view=outside");
    expect(first("all rows")).toBe("/records?view=rows");
    expect(first("data quality")).toBe("/reports/checks");
  });
  it("finds a page by the name it had before", () => {
    expect(first("plan tracker")).toBe("/orders");
    expect(first("closed dashboard")).toBe("/orders?view=handover&step=closed");
  });
});
