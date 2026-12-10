import { describe, expect, it } from "vitest";
import { spreadOverGroup } from "./groupSpread";
import { LV_CHAIN, LV_PRESS, LV_STAGES, LV_STEPS, lvCaps, lvChainError, lvChainViolation, lvComplete, lvStageCaps, lvStageChainError, lvStageOf, lvStepOf, lvStepsOf, type LvState } from "./lv";

const st = (over: Partial<LvState> = {}): LvState => ({ required: 10, punch: 0, bend: 0, paint: 0, delivered: 0, ...over });

describe("an LV panel's chain — punched, bent, painted, delivered", () => {
  it("passes the three stages in that order, then delivery", () => {
    expect(LV_STAGES).toEqual(["Punching", "Bending", "Painting"]);
    expect(LV_CHAIN).toEqual(["Punching", "Bending", "Painting", "Delivered"]);
  });

  it("has no welding stage — painting takes what is bent", () => {
    expect(LV_STAGES).not.toContain("Welding");
  });

  it("caps punching at the order quantity, and leaves it open when there is none", () => {
    expect(lvCaps(st({ punch: 4 }), "Punching").add).toBe(6);
    expect(lvCaps(st({ required: 0, punch: 4 }), "Punching").add).toBe(Number.POSITIVE_INFINITY);
  });

  it("lets each stage take only what the stage before it finished", () => {
    expect(lvCaps(st({ punch: 6, bend: 2 }), "Bending").add).toBe(4);
    expect(lvCaps(st({ bend: 6, paint: 5 }), "Painting").add).toBe(1);
    expect(lvCaps(st({ bend: 6, paint: 6 }), "Painting").add).toBe(0);
    expect(lvCaps(st({ paint: 7, delivered: 2 }), "Delivered").add).toBe(5);
  });

  it("will not take back what the next stage already consumed", () => {
    expect(lvCaps(st({ punch: 6, bend: 6 }), "Punching").sub).toBe(0);
    expect(lvCaps(st({ punch: 6, bend: 2 }), "Punching").sub).toBe(4);
    expect(lvCaps(st({ paint: 5, delivered: 3 }), "Painting").sub).toBe(2);
    expect(lvCaps(st({ delivered: 3 }), "Delivered").sub).toBe(3);
  });

  it("says why a change is refused, in the cell's own words", () => {
    expect(lvChainError(st({ punch: 3 }), "Bending", 4, "MO-1")).toMatch(/only 3 punched/);
    expect(lvChainError(st({ punch: 9 }), "Punching", 2, "MO-1")).toMatch(/order is for 10/);
    expect(lvChainError(st({ punch: 6, bend: 4 }), "Punching", -3, "MO-1")).toMatch(/cannot drop below 4/);
    expect(lvChainError(st({ punch: 6, bend: 4 }), "Punching", -2, "MO-1")).toBeNull();
    expect(lvChainError(st(), "Painting", 0, "MO-1")).toBeNull();
  });


  it("spreads a merged row's total over its MOs in order, each to its own room", () => {
    const members = [
      { mo: "MO-1", state: st({ required: 5, punch: 5, bend: 5 }) },
      { mo: "MO-2", state: st({ required: 8, punch: 8, bend: 3 }) },
      { mo: "MO-3", state: st({ required: 4, punch: 4, bend: 0 }) },
    ].map((r) => {
      const c = lvCaps(r.state, "Bending");
      return { mo: r.mo, capAdd: c.add, capSub: c.sub };
    });
    // 8 bent so far; 14 asked: MO-1 is full, MO-2 takes its last 5, MO-3 one
    expect(spreadOverGroup(members, 14 - 8).alloc).toEqual([{ mo: "MO-2", qty: 5 }, { mo: "MO-3", qty: 1 }]);
  });

  it("counts an order complete by its painted panels, capped at the order", () => {
    expect(lvComplete(st({ paint: 7 }))).toBe(7);
    expect(lvComplete(st({ paint: 12 }))).toBe(10);
  });
});

describe("lvChainViolation — the whole chain after an edit", () => {
  it("holds when every stage is within the one before it", () => {
    expect(lvChainViolation(st({ punch: 8, bend: 6, paint: 4, delivered: 2 }), "MO-1")).toBeNull();
  });

  it("catches a punching row lowered under the bending after it", () => {
    expect(lvChainViolation(st({ punch: 3, bend: 6 }), "MO-1")).toMatch(/6 bent but only 3 punched/);
  });

  it("names the LAST broken link first — delivery over painting before anything upstream", () => {
    expect(lvChainViolation(st({ punch: 1, bend: 5, paint: 5, delivered: 7 }), "MO-1")).toMatch(/delivered/);
  });

  it("catches punching beyond the order, and ignores the cap on an order with no quantity", () => {
    expect(lvChainViolation(st({ punch: 12 }), "MO-1")).toMatch(/for 10 — punched would reach 12/);
    expect(lvChainViolation(st({ required: 0, punch: 12 }), "MO-1")).toBeNull();
  });
});

describe("a part pressed after its punch — punching in two steps", () => {
  /** Punched 8, pressed 5, bent 3 of 10. */
  const pressed = st({ punched: 8, punch: 5, bend: 3 });

  it("puts the press after the punch, as a step and never as a stage", () => {
    expect(LV_STEPS).toEqual(["Punching", "Pressing", "Bending", "Painting", "Delivered"]);
    expect(LV_STAGES).not.toContain(LV_PRESS);
    expect(lvStepsOf(pressed)).toEqual(LV_STEPS);
    expect(lvStepsOf(st({ punch: 5 }))).toEqual(LV_CHAIN); // punching is one step
  });


  it("reads each step's figure: the punch's the punched, the press's — and the stage's — the pressed", () => {
    expect(lvStepOf(pressed, "Punching")).toBe(8);
    expect(lvStepOf(pressed, LV_PRESS)).toBe(5);
    expect(lvStageOf(pressed, "Punching")).toBe(5); // through punching
    expect(lvStepOf(pressed, "Bending")).toBe(3);
    // one step: the same figure either way
    expect(lvStepOf(st({ punch: 4 }), "Punching")).toBe(4);
  });

  it("gives each step the room the step before left it, and holds it to the step after", () => {
    expect(lvCaps(pressed, "Punching")).toEqual({ add: 2, sub: 3 }); // up to the order, down to the pressed
    expect(lvCaps(pressed, LV_PRESS)).toEqual({ add: 3, sub: 2 }); // up to the punched, down to the bent
    expect(lvCaps(pressed, "Bending")).toEqual({ add: 2, sub: 3 }); // up to the pressed
    // no press where punching is one step
    expect(lvCaps(st({ punch: 5 }), LV_PRESS)).toEqual({ add: 0, sub: 0 });
  });

  it("says which step holds a change back", () => {
    expect(lvChainError(pressed, LV_PRESS, 3, "MO-1 Box assy")).toBeNull();
    expect(lvChainError(pressed, LV_PRESS, 4, "MO-1 Box assy")).toBe("Chain check: MO-1 Box assy would have 9 pressed but only 8 punched — max extra now: 3.");
    expect(lvChainError(pressed, "Bending", 3, "MO-1 Box assy")).toBe("Chain check: MO-1 Box assy would have 6 bent but only 5 pressed — max extra now: 2.");
    expect(lvChainError(pressed, "Punching", -4, "MO-1 Box assy")).toBe("Chain check: MO-1 Box assy cannot drop below 5 punched — 5 already went on to pressing. Undo the later stage first.");
    expect(lvChainError(pressed, LV_PRESS, -3, "MO-1 Box assy")).toBe("Chain check: MO-1 Box assy cannot drop below 3 pressed — 3 already went on to bending. Undo the later stage first.");
    expect(lvChainError(st({ punch: 5 }), LV_PRESS, 1, "MO-2")).toMatch(/MO-2 is not pressed/);
  });

  it("moves both steps with a record of the whole stage", () => {
    expect(lvStageCaps(pressed, "Punching")).toEqual({ add: 2, sub: 2 }); // the punch's room up, the press's down
    expect(lvStageCaps(pressed, "Bending")).toEqual(lvCaps(pressed, "Bending"));
    expect(lvStageCaps(st({ punch: 5, bend: 1 }), "Punching")).toEqual({ add: 5, sub: 4 });
    expect(lvStageChainError(pressed, "Punching", 3, "MO-1 Box assy")).toMatch(/would have 11 punched but the order is for 10/);
    expect(lvStageChainError(pressed, "Punching", -3, "MO-1 Box assy")).toMatch(/cannot drop below 3 pressed/);
    expect(lvStageChainError(pressed, "Punching", -2, "MO-1 Box assy")).toBeNull();
  });



  it("judges the whole chain with the press in it", () => {
    expect(lvChainViolation(pressed, "MO-1")).toBeNull();
    expect(lvChainViolation(st({ punched: 4, punch: 5 }), "MO-1")).toMatch(/5 pressed but only 4 punched — pressed must stay ≤ punched/);
    expect(lvChainViolation(st({ punched: 8, punch: 2, bend: 3 }), "MO-1")).toMatch(/3 bent but only 2 pressed — bent must stay ≤ pressed/);
    expect(lvChainViolation(st({ punched: 12, punch: 5 }), "MO-1")).toMatch(/for 10 — punched would reach 12/);
  });
});
