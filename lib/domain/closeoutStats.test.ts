import { describe, it, expect } from "vitest";
import { buildClosedDashboard, closedDayOf, previousPeriod, productSeries, resolveClosedBasis, resolveClosedPeriod } from "./closeoutStats";

describe("productSeries", () => {
  it("folds the sheet's product names however typed, keeps any other product by name, Other only for none", () => {
    expect(productSeries("Tank")).toBe("Tank");
    expect(productSeries(" top  cover ")).toBe("Top Cover");
    expect(productSeries("CB")).toBe("Cable Box");
    expect(productSeries("enclosure")).toBe("Encloser");
    expect(productSeries("Arrester")).toBe("Arrester Bracket");
    expect(productSeries("arrester bracket")).toBe("Arrester Bracket");
    expect(productSeries("Arrestor Bracket")).toBe("Arrester Bracket");
    expect(productSeries("AR")).toBe("Arrester Bracket");
    expect(productSeries("Radiator")).toBe("Radiator");
    expect(productSeries("radiator ")).toBe("Radiator");
    expect(productSeries("RADIATOR")).toBe("Radiator");
    expect(productSeries("oil  pump")).toBe("Oil Pump");
    expect(productSeries("HV Bushing")).toBe("HV Bushing");
    expect(productSeries(null)).toBe("Other");
    expect(productSeries("  ")).toBe("Other");
  });
});



describe("resolveClosedPeriod", () => {
  const today = "2026-11-24";
  it("defaults to the last 30 days and reads every preset", () => {
    expect(resolveClosedPeriod({}, today)).toEqual({ range: "30d", fromISO: "2026-10-26", toISO: today });
    expect(resolveClosedPeriod({ range: "7d" }, today)).toEqual({ range: "7d", fromISO: "2026-11-18", toISO: today });
    expect(resolveClosedPeriod({ range: "today" }, today)).toEqual({ range: "today", fromISO: today, toISO: today });
    expect(resolveClosedPeriod({ range: "yesterday" }, today)).toEqual({ range: "yesterday", fromISO: "2026-11-23", toISO: "2026-11-23" });
    expect(resolveClosedPeriod({ range: "month" }, today)).toEqual({ range: "month", fromISO: "2026-11-01", toISO: today });
    expect(resolveClosedPeriod({ range: "all" }, today)).toEqual({ range: "all", fromISO: null, toISO: today });
    expect(resolveClosedPeriod({ range: "nonsense" }, today).range).toBe("30d");
  });
  it("reads a custom period either way round, and falls back when its days are bad", () => {
    expect(resolveClosedPeriod({ range: "custom", from: "2026-11-10", to: "2026-11-01" }, today)).toEqual({ range: "custom", fromISO: "2026-11-01", toISO: "2026-11-10" });
    expect(resolveClosedPeriod({ range: "custom", from: "x", to: "2026-11-01" }, today).range).toBe("30d");
  });
});

describe("previousPeriod", () => {
  it("is as many days just before, and none for All", () => {
    expect(previousPeriod({ fromISO: "2026-11-18", toISO: "2026-11-24" })).toEqual({ fromISO: "2026-11-11", toISO: "2026-11-17" });
    expect(previousPeriod({ fromISO: "2026-11-24", toISO: "2026-11-24" })).toEqual({ fromISO: "2026-11-23", toISO: "2026-11-23" });
    expect(previousPeriod({ fromISO: null, toISO: "2026-11-24" })).toBeNull();
  });
});

describe("closedDayOf", () => {
  it("counts on the Done day, else on the logged day", () => {
    expect(closedDayOf("2026-11-20", "2026-11-18")).toBe("2026-11-20");
    expect(closedDayOf(null, "2026-11-18")).toBe("2026-11-18");
  });
  it("counts on the logged day when asked", () => {
    expect(closedDayOf("2026-11-20", "2026-11-18", "logged")).toBe("2026-11-18");
    expect(closedDayOf("2026-11-20", "2026-11-18", "closed")).toBe("2026-11-20");
  });
});

describe("resolveClosedBasis", () => {
  it("is the closed day unless the address says logged", () => {
    expect(resolveClosedBasis({})).toBe("closed");
    expect(resolveClosedBasis({ basis: "logged" })).toBe("logged");
    expect(resolveClosedBasis({ basis: "nonsense" })).toBe("closed");
  });
});

describe("buildClosedDashboard", () => {
  const period = { range: "custom" as const, fromISO: "2026-11-20", toISO: "2026-11-22" };
  const rows = [
    { line: "TR", product: "Tank", qty: 2, dayISO: "2026-11-20" },
    { line: "TR", product: "tank", qty: 3, dayISO: "2026-11-22" },
    { line: "TR", product: "TC", qty: 1, dayISO: "2026-11-22" },
    { line: "LV", product: "USS", qty: 4, dayISO: "2026-11-21" },
    { line: "TR", product: "Tank", qty: 10, dayISO: "2026-11-18" }, // the compared period
    { line: "TR", product: "Radiator", qty: 1, dayISO: "2026-11-17" }, // the compared period only
    { line: "TR", product: "Tank", qty: 99, dayISO: "2026-11-10" }, // outside both
    { line: "TR", product: "Tank", qty: 99, dayISO: "2026-11-23" }, // after the period
  ];
  const d = buildClosedDashboard(rows, period);

  it("lays every day of the period, the empty ones too, with each product's quantity", () => {
    expect(d.days.map((x) => x.dayISO)).toEqual(["2026-11-20", "2026-11-21", "2026-11-22"]);
    expect(d.days[2]).toMatchObject({ total: 4, rows: 2, byProduct: { Tank: 3, "Top Cover": 1 } });
    expect(d.days[1].byProduct).toEqual({ USS: 4 });
  });

  it("totals each product against the days just before, in the colour map's order", () => {
    expect(d.series).toEqual(["Tank", "Top Cover", "USS", "Radiator"]);
    expect(d.products.find((p) => p.series === "Tank")).toMatchObject({ qty: 5, rows: 2, prevQty: 10, prevRows: 1 });
    expect(d.products.find((p) => p.series === "Radiator")).toMatchObject({ qty: 0, rows: 0, prevQty: 1 });
    expect(d.totals).toEqual({ qty: 10, rows: 4, prevQty: 11, prevRows: 2, byLine: { TR: 6, LV: 4 } });
  });

  it("for All, starts at the first closed day and compares with nothing", () => {
    const all = buildClosedDashboard(rows.slice(0, 4), { range: "all", fromISO: null, toISO: "2026-11-22" });
    expect(all.days[0].dayISO).toBe("2026-11-20");
    expect(all.prev).toBeNull();
    expect(all.totals.prevQty).toBeNull();
    expect(all.products[0].prevQty).toBeNull();
  });

  it("is empty with no rows", () => {
    const none = buildClosedDashboard([], { range: "all", fromISO: null, toISO: "2026-11-22" });
    expect(none.days).toEqual([]);
    expect(none.totals.qty).toBe(0);
  });
});
