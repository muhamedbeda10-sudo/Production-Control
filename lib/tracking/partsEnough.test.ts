import { describe, expect, it } from "vitest";
import type { NeedPart, NeedRow } from "./orderNeeds";
import { componentTitle, enoughStages, enoughTitle, opensAt, partsEnough, piecesWords } from "./partsEnough";

const part = (label: string, perUnit: number, done: number, units: number, more: Partial<NeedPart> = {}): NeedPart => ({ label, perUnit, key: true, cells: { Cut: { done, plan: units * perUnit, short: 0 } }, ...more });
const row = (name: string, parts: NeedPart[]): NeedRow => ({ key: name, name, need: 30, stages: [], holds: "Cut", left: 1, words: "", parts });

describe("what each part is enough for", () => {
  const core = row("Core", [part("#5 Foot", 2, 42, 30), part("#4 Bridge", 2, 35, 30), part("#2 Beam", 2, 60, 30), part("#9 Washer", 8, 0, 30, { key: false })]);
  const cover = row("Top Cover", [part("#1 Plate", 1, 30, 30)]);

  it("counts whole units of a part's pieces, the shortest first, and never more than are ordered", () => {
    const e = partsEnough([core, cover, row("Tank", [part("#3 Base", 1, 45, 30)])], "Cut");
    expect(e.rows.map((r) => [r.name, r.units, r.plan, r.short.map((p) => [p.label, p.units]), r.full])).toEqual([["Core", 17, 30, [["#4 Bridge", 17], ["#5 Foot", 21]], 1]]);
    expect(e.done).toEqual(["Top Cover", "Tank"]);
    expect(componentTitle(e.rows[0])).toBe("Core: #4 Bridge holds it at 17 of 30");
    expect(piecesWords(e.rows[0].short[0])).toBe("35 of 60 pieces, 2 a unit");
  });
  it("puts the component with the smallest share of its units first and says it", () => {
    const e = partsEnough([core, row("Tank", [part("#3 Base", 1, 0, 30)])], "Cut");
    expect(e.rows.map((r) => r.name)).toEqual(["Tank", "Core"]);
    expect(enoughTitle(e)).toBe("No whole tank is cut yet");
    expect(enoughTitle(partsEnough([core], "Cut"))).toBe("The parts cut make 17 of 30 at the core");
    expect(enoughTitle(partsEnough([cover], "Cut"))).toBe("Every key part is cut");
    expect(enoughTitle(partsEnough([row("Main doors", [part("Main door", 1, 0, 30)])], "Cut"))).toBe("No whole set of main doors is cut yet");
  });
  it("counts a whole unit of a part cut in fractions", () => expect(partsEnough([row("Tank", [part("#1", 0.1, 0.3, 3)])], "Cut").done).toEqual(["Tank"]));
  it("names a component every order finished, whose parts stand at no stage any more", () => {
    const over = { ...row("Core", [{ ...part("#1 Beam", 2, 60, 30), cells: {} }]), stages: [{ stage: "Cut" as const, done: 30 }] };
    expect(partsEnough([over, cover], "Cut").done).toEqual(["Core", "Top Cover"]);
    expect(partsEnough([{ ...over, stages: [{ stage: "Weld" as const, done: 30 }] }], "Cut").done).toEqual([]);
  });
  it("opens on the first stage with a part short", () => {
    const door = row("Main doors", [{ ...part("Main door", 1, 30, 30), cells: { Cut: { done: 30, plan: 30, short: 0 }, Bend: { done: 12, plan: 30, short: 1 }, Delivered: { done: 0, plan: 30, short: 0 } } }]);
    expect(enoughStages([door])).toEqual(["Cut", "Bend"]);
    expect(opensAt([door])).toBe("Bend");
    expect(opensAt([row("Case", [])])).toBeNull();
  });
});
