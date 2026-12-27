import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ENG } from "./engine";
import { readInputsFile } from "./numberLock";
import { orderHref } from "@/lib/domain/links";
import { deliveryRiskMarkdown, deliveryRiskOf, willBeLateOf } from "./deliveryRisk";
import { countOn } from "./watchList";

const base = readInputsFile(fileURLToPath(new URL("../../tests/fixtures/tracking/inputs-2026-12-09.json.gz", import.meta.url)));
const out = ENG.computeAll(structuredClone(base));

describe("the orders at risk, as the tool and the morning alert list them (ADR 0062, #522)", () => {
  const r = deliveryRiskOf(out, base.rd as number);
  it("lists every order the engine marks at risk, on its line, and nothing else", () => {
    expect(countOn(r.byLine)).toBe(out.result.orders.filter((o) => o.atRisk).length);
    for (const o of r.byLine.TR) expect(out.result.orders.find((x) => x.tab === "TX" && String(x.mo) === o.mo)?.atRisk).toBe(true);
    expect(r.byLine.LV.concat(r.byLine.MB).every((o) => o.line !== "TR")).toBe(true);
  });
  it("gives each its due day, projected finish after it, and a Plan Tracker link of its line", () => {
    for (const o of r.byLine.TR) {
      expect(o.projected > o.due).toBe(true);
      expect(o.daysAfterDue).toBeGreaterThan(0);
      expect(o.href).toBe(orderHref({ mo: o.mo, line: "TR" }));
    }
    const days = r.byLine.TR.map((o) => o.due);
    expect(days).toEqual([...days].sort());
  });
  it("words the alert per line, only the lines asked, each MO a link", () => {
    const md = deliveryRiskMarkdown(r, ["TR", "LV", "MB"]);
    expect(md).toContain("**TR**");
    for (const o of r.byLine.TR) expect(md).toContain(`[${o.mo}](${o.href})`);
    expect(deliveryRiskMarkdown(r, ["LV"])).not.toContain("**TR**");
  });
});

describe("what the pages say will be late (R015, ADR 0141)", () => {
  const w = willBeLateOf(out), risk = deliveryRiskOf(out, base.rd as number);
  it("a transformer order open, not late, and projected after its due day, however far that is; each order once", () => {
    const want = new Set(out.result.orders.filter((o) => o.tab === "TX" && o.status === "In Progress" && Number(o.projectedFinish) > Number(o.dueDate)).map((o) => String(o.mo)));
    expect(new Set(w.TR.map((o) => o.mo))).toEqual(want);
    expect(w.TR).toHaveLength(want.size);
    for (const o of risk.byLine.TR) if (out.result.orders.find((x) => String(x.mo) === o.mo)?.status === "In Progress") expect(want.has(o.mo)).toBe(true);
  });
  it("the panels and the meter boxes stay the engine's at risk", () => {
    expect([w.LV, w.MB]).toEqual([risk.byLine.LV, risk.byLine.MB]);
  });
});
