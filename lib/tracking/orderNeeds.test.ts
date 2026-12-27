import { expect, it } from "vitest";
import { finishWords, inAreaWords, needRows, needWords, paintedWords, type NeedRow } from "./orderNeeds";

const row = (name: string, need: number, done: number[], stages = ["Cut", "Weld", "Blast", "Paint", "Delivered"] as const): NeedRow => {
  const st = stages.map((stage, i) => ({ stage, done: done[i] }));
  return { key: name, name, need, stages: st, holds: st.find((s) => s.done < need)?.stage ?? null, left: Math.max(0, need - done[done.length - 2]), words: "", parts: [] };
};

it("says what each component needs next, the first stage it is held at first", () => {
  const tank = row("Tank", 60, [60, 60, 57, 57, 57]), box = row("Cable box", 60, [58, 58, 58, 58, 57]);
  expect(needWords(tank.stages, 60, [])).toBe("3 are welded, waiting for shot blasting");
  expect(needWords(box.stages, 60, [{ no: 4, name: "Side", short: 1 } as never])).toBe("Cut 1 more piece of part 4 for the next unit. 1 painted, not delivered");
  expect(needWords(box.stages, 60, [])).toBe("2 still to cut. 1 painted, not delivered");
  expect(needWords(row("Core frame", 60, [60, 60, 60, 60, 60]).stages, 60, [])).toBe("Finished");
});

it("counts what finishes an order, or a BoM, in one sentence", () => {
  const rows = [row("Tank", 60, [60, 60, 57, 57, 57]), row("Cable box", 60, [58, 58, 58, 58, 57]), row("Top cover", 60, [60, 60, 60, 60, 60])];
  expect(finishWords(rows)).toEqual({ title: "Two things finish this order", sub: "3 tanks through shot blasting and painting, 2 cable boxes from cutting on" });
  expect(finishWords(rows.slice(0, 1), "BoM").title).toBe("One thing finishes this BoM");
  expect(finishWords(rows.slice(2)).title).toBe("Everything is finished");
});

it("tells what is painted and what of it is still in our area", () => {
  const rows = [row("Tank", 60, [60, 60, 57, 57, 57]), row("Cable box", 60, [58, 58, 58, 58, 57])];
  expect(paintedWords(rows)).toBe("57 tanks, 58 cable boxes");
  expect(inAreaWords(rows)).toBe("1 cable box");
});

it("a BoM's order whose part skips a stage is through it with what its stage before made", () => {
  const cell = (segments: { stage: string; done: number }[]) => ({ M: { need: 10, done: 0, outside: 0, holds: null, segments } });
  const board = { line: "MB" as const, columns: [{ key: "M", label: "Main doors" }] };
  const all = ["Punching", "Pressing", "Bending", "Welding", "Painting"].map((stage) => ({ stage, done: 10 }));
  const [r] = needRows(board, [cell(all), cell(all.filter((s) => s.stage !== "Pressing"))], []);
  expect(r.holds).toBeNull();
  expect(r.stages.find((s) => s.stage === "Press")?.done).toBe(20);
});

it("marks the component one order is held by, as Orders names it, and none over several orders (R031)", () => {
  const cell = (holds: "Cut" | null) => ({ need: 10, done: 0, outside: 0, holds, segments: [{ stage: "Punching", done: 0 }] });
  const board = { line: "MB" as const, columns: [{ key: "A", label: "Main doors" }, { key: "B", label: "Hinge cover" }] };
  const one = { A: cell(null), B: cell("Cut") };
  expect(needRows(board, [one], []).filter((r) => r.holdsOrder).map((r) => r.name)).toEqual(["Hinge cover"]);
  expect(needRows(board, [one, one], []).some((r) => r.holdsOrder)).toBe(false);
});
