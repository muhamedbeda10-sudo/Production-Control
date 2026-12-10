import { describe, expect, it } from "vitest";
import { LV_CHAIN, LV_PRESS, LV_STAGES, LV_STEPS, boxLineOf, lvComplete, lvStageOf, lvStepOf, rowsOfLine, type LvState } from "./lv";

describe("the box plans' lines (ADR 0026)", () => {
  it("a meter box order is the MB line's, any other box order the panels'", () => {
    expect(boxLineOf("MB")).toBe("MB");
    expect(boxLineOf("")).toBe("LV");
    const rows = [{ mo: "A", family: "" }, { mo: "B", family: "MB" }, { mo: "C", family: "" }];
    expect(rowsOfLine(rows, "LV").map((r) => r.mo)).toEqual(["A", "C"]);
    expect(rowsOfLine(rows, "MB").map((r) => r.mo)).toEqual(["B"]);
  });
});

const st = (over: Partial<LvState> = {}): LvState => ({ required: 10, punch: 0, bend: 0, paint: 0, delivered: 0, ...over });

describe("an LV panel's chain — punched, bent, painted, delivered", () => {
  it("passes the three stages in that order, then delivery", () => {
    expect(LV_STAGES).toEqual(["Punching", "Bending", "Painting"]);
    expect(LV_CHAIN).toEqual(["Punching", "Bending", "Painting", "Delivered"]);
  });

  it("has no welding stage — painting takes what is bent", () => {
    expect(LV_STAGES).not.toContain("Welding");
  });

  it("counts an order complete by its painted panels, capped at the order", () => {
    expect(lvComplete(st({ paint: 7 }))).toBe(7);
    expect(lvComplete(st({ paint: 12 }))).toBe(10);
  });
});

describe("a part pressed after its punch — punching in two steps", () => {
  /** Punched 8, pressed 5, bent 3 of 10. */
  const pressed = st({ punched: 8, punch: 5, bend: 3 });

  it("puts the press after the punch, as a step and never as a stage", () => {
    expect(LV_STEPS).toEqual(["Punching", "Pressing", "Bending", "Painting", "Delivered"]);
    expect(LV_STAGES).not.toContain(LV_PRESS); // punching is one step
  });


  it("reads each step's figure: the punch's the punched, the press's — and the stage's — the pressed", () => {
    expect(lvStepOf(pressed, "Punching")).toBe(8);
    expect(lvStepOf(pressed, LV_PRESS)).toBe(5);
    expect(lvStageOf(pressed, "Punching")).toBe(5); // through punching
    expect(lvStepOf(pressed, "Bending")).toBe(3);
    // one step: the same figure either way
    expect(lvStepOf(st({ punch: 4 }), "Punching")).toBe(4);
  });
});
