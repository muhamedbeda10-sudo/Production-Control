import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ENG } from "./engine";
import { readInputsFile } from "./numberLock";
import { orderHref } from "@/lib/domain/links";
import { deliveryRiskMarkdown, deliveryRiskOf, dueOrdersOf } from "./deliveryRisk";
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

describe("what the pages judge will be late by (R015)", () => {
  it("every order with its due day, whether it is open and not late, and the engine's at risk", () => {
    const due = dueOrdersOf(out), risk = Object.values(deliveryRiskOf(out, base.rd as number).byLine).flat();
    expect(due.filter((o) => o.open)).toHaveLength(out.result.orders.filter((o) => o.status === "In Progress").length);
    for (const r of risk) expect(due.find((o) => o.line === r.line && o.mo === r.mo && o.atRisk)).toMatchObject({ due: r.due });
  });
});
