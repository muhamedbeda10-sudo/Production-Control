import { describe, expect, it } from "vitest";
import { spreadOverGroup } from "./groupSpread";
import {
  LV_CHAIN, LV_PRESS, LV_STAGES, LV_STEPS, LV_TRACKER_STAGES, isLvChainStage, isLvFloorOnlyStage, isLvStep, isLvTrackerStage, isLvTrackerStep, lvCaps, lvChainError, lvChainViolation, lvComplete, lvDeptPermKey, lvFed,
  isLvFloorStage, lvFloorOnlyRefusal, lvFloorRecordedWords, lvPermKey, lvStageBefore, lvStageAt, lvStageCaps, lvStageChainError, lvStageOf, lvStepOf, lvStepsOf, lvWaiting, lvWorklistBucket, type LvState,
} from "./lv";

const st = (over: Partial<LvState> = {}): LvState => ({ required: 10, punch: 0, bend: 0, paint: 0, delivered: 0, ...over });

describe("an LV panel's chain — punched, bent, painted, delivered", () => {
  it("passes the three stages in that order, then delivery", () => {
    expect(LV_STAGES).toEqual(["Punching", "Bending", "Painting"]);
    expect(LV_CHAIN).toEqual(["Punching", "Bending", "Painting", "Delivered"]);
  });

  it("has no welding stage — painting takes what is bent", () => {
    expect(LV_STAGES).not.toContain("Welding");
    expect(isLvChainStage("Welding")).toBe(false);
    expect(isLvStep("Welding")).toBe(false);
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

  it("types every tracker column with the stage's own key — the worklist's", () => {
    expect(lvPermKey("Punching")).toBe("lv.punching");
    expect(lvPermKey("Bending")).toBe("lv.bending");
    expect(lvPermKey("Painting")).toBe("lv.painting");
    expect(lvPermKey("Delivered")).toBe("lv.tracker.delivered");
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

describe("an LV stage's worklist", () => {
  it("owes what the stage before finished and this one has not", () => {
    expect(lvWaiting(st({ punch: 8, bend: 3 }), "Bending")).toBe(5);
    expect(lvWaiting(st({ required: 10, punch: 4 }), "Punching")).toBe(6);
    expect(lvWaiting(st({ bend: 6, paint: 6 }), "Painting")).toBe(0);
  });

  it("owes nothing on an order with no quantity — there is no plan to work from", () => {
    expect(lvWaiting(st({ required: 0 }), "Punching")).toBe(0);
  });

  it("knows what the stage before has handed over — the plan, for punching", () => {
    expect(lvFed(st({ punch: 4 }), "Punching")).toBe(10);
    expect(lvFed(st({ required: 0, punch: 4 }), "Punching")).toBe(0);
    expect(lvFed(st({ punch: 4, bend: 1 }), "Bending")).toBe(4);
    expect(lvFed(st({ bend: 6 }), "Painting")).toBe(6);
  });

  it("puts every open order in exactly one place on the list", () => {
    // 4 punched, all 4 bent, 10 ordered: bending has caught up with punching
    // and waits for more — it must not vanish from the bending list
    const caughtUp = st({ required: 10, punch: 4, bend: 4 });
    expect(lvWorklistBucket(caughtUp, "Bending")).toBe("upstream");
    expect(lvWorklistBucket(caughtUp, "Painting")).toBe("rows");
    expect(lvWaiting(caughtUp, "Painting")).toBe(4);
    expect(lvWorklistBucket(caughtUp, "Punching")).toBe("rows");
    expect(lvWorklistBucket(st({ required: 10, punch: 0 }), "Bending")).toBe("upstream");
    expect(lvWorklistBucket(st({ required: 10, punch: 10, bend: 10 }), "Bending")).toBe("finished");
  });

  it("names an order with no quantity rather than hiding it among the unfed", () => {
    expect(lvWorklistBucket(st({ required: 0, punch: 3 }), "Punching")).toBe("unplanned");
    expect(lvWorklistBucket(st({ required: 0 }), "Bending")).toBe("unplanned");
    // what the stages before did on it is still real work for the next one
    expect(lvWorklistBucket(st({ required: 0, punch: 3 }), "Bending")).toBe("rows");
    expect(lvWorklistBucket(st({ required: 0, punch: 3, bend: 3 }), "Bending")).toBe("upstream");
  });

  it("opens each worklist with the panels' own key for that stage", () => {
    expect(lvDeptPermKey("Punching")).toBe("lv.punching");
    expect(lvDeptPermKey("Bending")).toBe("lv.bending");
    expect(lvDeptPermKey("Painting")).toBe("lv.painting");
  });

  it("knows the stage each bay of the shared floor works on a panel", () => {
    expect(lvStageAt("Cut")).toBe("Punching"); // the fabrication bay's punches
    expect(lvStageAt("Welding")).toBeNull(); // the welding bay takes no panels
    expect(lvStageAt("Painting")).toBe("Painting");
    expect(lvStageAt("ShotBlast")).toBeNull(); // takes no panels
  });

  it("types punching — with its press — and bending on the Plan Tracker, and bending and painting on the Floor", () => {
    expect(LV_TRACKER_STAGES).toEqual(["Punching", "Bending"]);
    expect(isLvTrackerStep("Punching")).toBe(true);
    expect(isLvTrackerStep(LV_PRESS)).toBe(true);
    expect(isLvTrackerStep("Bending")).toBe(true);
    expect(isLvTrackerStep("Painting")).toBe(false);
    expect(isLvTrackerStep("Delivered")).toBe(false);
    // the press is punching's second step, never a tracker stage of its own
    expect(["Punching", LV_PRESS, "Bending", "Painting", "Delivered", "Welding"].filter(isLvTrackerStage)).toEqual(["Punching", "Bending"]);
    // the stages recorded on their Floor page: the ones after punching — never the press, the delivery or a stage that is gone
    expect(["Punching", LV_PRESS, "Bending", "Painting", "Delivered", "Welding"].filter(isLvFloorStage)).toEqual(["Bending", "Painting"]);
    // bending is recorded on both screens; painting on its Floor page alone
    expect(["Punching", LV_PRESS, "Bending", "Painting", "Delivered", "Welding"].filter(isLvFloorOnlyStage)).toEqual(["Painting"]);
    expect([lvStageBefore("Bending"), lvStageBefore("Painting")]).toEqual(["Punching", "Bending"]);
    expect(lvFloorRecordedWords("Painting")).toBe("recorded on Floor → LV Painting");
  });

  it("says where painting is recorded, and on what bending handed over", () => {
    expect(lvFloorOnlyRefusal("Painting")).toBe("Painting is recorded on the Floor (Floor → LV Painting), on what bending handed over — the Plan Tracker takes the Punch and Bend columns only.");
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
    expect(isLvStep(LV_PRESS)).toBe(true);
    expect(isLvChainStage(LV_PRESS)).toBe(false);
    expect(LV_STAGES).not.toContain(LV_PRESS);
    expect(lvStepsOf(pressed)).toEqual(LV_STEPS);
    expect(lvStepsOf(st({ punch: 5 }))).toEqual(LV_CHAIN); // punching is one step
  });

  it("is typed under punching's key", () => {
    expect(lvPermKey(LV_PRESS)).toBe("lv.punching");
    expect(lvPermKey("Punching")).toBe("lv.punching");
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

  it("owes punching the punch, the press what is punched, and bending what is pressed", () => {
    expect(lvWaiting(pressed, "Punching")).toBe(2);
    expect(lvWaiting(pressed, LV_PRESS)).toBe(3);
    expect(lvWaiting(pressed, "Bending")).toBe(2);
    expect(lvFed(pressed, LV_PRESS)).toBe(8);
    expect(lvFed(pressed, "Bending")).toBe(5);
    expect(lvFed(pressed, "Punching")).toBe(10);
  });

  it("places a pressed part on its lists step by step", () => {
    expect(lvWorklistBucket(pressed, "Punching")).toBe("rows");
    expect(lvWorklistBucket(pressed, LV_PRESS)).toBe("rows");
    // all punched: the punch is finished, the press still owes
    const punchedOut = st({ punched: 10, punch: 6 });
    expect(lvWorklistBucket(punchedOut, "Punching")).toBe("finished");
    expect(lvWorklistBucket(punchedOut, LV_PRESS)).toBe("rows");
    // pressed all that is punched: the press waits on the punch
    expect(lvWorklistBucket(st({ punched: 6, punch: 6 }), LV_PRESS)).toBe("upstream");
    expect(lvWorklistBucket(st({ punched: 10, punch: 10 }), LV_PRESS)).toBe("finished");
    expect(lvWorklistBucket(st({ required: 0, punched: 0, punch: 0 }), LV_PRESS)).toBe("unplanned");
  });

  it("judges the whole chain with the press in it", () => {
    expect(lvChainViolation(pressed, "MO-1")).toBeNull();
    expect(lvChainViolation(st({ punched: 4, punch: 5 }), "MO-1")).toMatch(/5 pressed but only 4 punched — pressed must stay ≤ punched/);
    expect(lvChainViolation(st({ punched: 8, punch: 2, bend: 3 }), "MO-1")).toMatch(/3 bent but only 2 pressed — bent must stay ≤ pressed/);
    expect(lvChainViolation(st({ punched: 12, punch: 5 }), "MO-1")).toMatch(/for 10 — punched would reach 12/);
  });
});
