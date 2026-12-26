import { describe, expect, it } from "vitest";
import { appNav, navHere, PHONE_BAR, type NavAccess, type NavLocation } from "./appNav";
import { matchPages } from "./globalSearch";

const owner: NavAccess = { canSee: () => true, isAdmin: true, isOwner: true };
const at = (pathname: string, search = ""): NavLocation => ({ pathname, search });
const hiding = (...hidden: string[]): NavAccess["canSee"] => (href) => !hidden.includes(href);
const labels = (ps: { label: string }[]) => ps.map((p) => p.label);

describe("ADR 0130, 0140: six pages and Setup", () => {
  it("offers the owner the six pages in the day's order, and Setup's five", () => {
    const nav = appNav(owner, at("/today"));
    expect(labels(nav.pages)).toEqual(["Today", "Dashboard", "Orders", "Records", "Handover", "Report"]);
    expect(labels(nav.setup)).toEqual(["Parts maps", "Factory settings", "Forms", "Users", "Change history"]);
  });

  it("ADR 0140: a phone's bar holds four of them, and More", () => {
    expect(PHONE_BAR.length).toBeLessThanOrEqual(4);
    expect(appNav(owner, at("/today")).pages.filter((p) => !PHONE_BAR.includes(p.id)).map((p) => p.label)).toEqual(["Records", "Handover"]);
  });

  it("ADR 0110: no way to the cutting planner, a separate application", () => {
    expect(appNav(owner, at("/today")).search.filter((p) => /planner|planning/i.test(`${p.label} ${p.href}`))).toEqual([]);
  });

  it("offers only what the account sees; Users the owner's, Change history an admin's", () => {
    expect(labels(appNav({ ...owner, canSee: hiding("/handover", "/records", "/shifts") }, at("/today")).pages)).toEqual(["Today", "Dashboard", "Orders", "Report"]);
    expect(labels(appNav({ ...owner, isOwner: false }, at("/today")).setup)).toEqual(["Parts maps", "Factory settings", "Forms", "Change history"]);
    expect(labels(appNav({ canSee: () => true, isAdmin: false, isOwner: false }, at("/today")).setup)).toEqual(["Parts maps", "Factory settings", "Forms"]);
  });

  it("opens Records on the attendance for an account that sees the floor's records and not the papers", () => {
    const floor = appNav({ ...owner, canSee: hiding("/records") }, at("/today")), papers = appNav({ ...owner, canSee: hiding("/shifts") }, at("/today"));
    expect(floor.pages[3]).toMatchObject({ label: "Records", href: "/records?view=attendance" });
    expect(papers.pages[3]).toMatchObject({ label: "Records", href: "/records" });
    expect(papers.search.map((p) => p.href)).not.toContain("/records?view=attendance");
  });

  it("opens Orders on a line the account sees", () => {
    expect(appNav({ ...owner, canSee: hiding("/orders", "/orders?line=TR") }, at("/today")).pages[2]).toMatchObject({ label: "Orders", href: "/orders?line=LV" });
  });

  it("lights the page an address is of, whichever of its faces it opens", () => {
    const here = (l: NavLocation) => navHere(appNav(owner, l))?.label ?? null;
    expect(here(at("/orders"))).toBe("Orders");
    expect(here(at("/trace", "mo=PF01/MO/1"))).toBe("Orders");
    expect(here(at("/records", "view=stops"))).toBe("Records");
    expect(here(at("/handover", "step=mtr"))).toBe("Handover");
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
    expect(first("weekly")).toBe("/orders?line=TR&view=week");
    expect(first("machine stops")).toBe("/records?view=stops");
    expect(first("closed on")).toBe("/handover?step=closed");
    expect(first("data quality")).toBe("/reports/checks");
  });
  it("finds a page by the name it had before", () => {
    expect(first("plan tracker")).toBe("/orders");
    expect(first("closed dashboard")).toBe("/handover?step=closed");
  });
});
