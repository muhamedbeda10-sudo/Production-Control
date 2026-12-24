import { describe, expect, it } from "vitest";
import { daySteps, missingWords } from "./daySteps";

type Steps = Parameters<typeof daySteps>[0];
const steps = (x: Partial<Steps>) => ({ papers: { expected: 4, received: 4, missing: [] }, rows: { look: 0, total: 20, kinds: [] }, report: { status: "Ready", blocked: 0, warnings: 0 }, ...x }) as unknown as Steps;

describe("missingWords", () => {
  it("names a department once with its shifts", () => expect(missingWords([{ dept: "Bending", shift: "Day" }, { dept: "Painting", shift: "Day" }, { dept: "Painting", shift: "Night" }])).toBe("Bending day, Painting day and night"));
  it("names three and counts the rest", () => expect(missingWords(["A", "B", "C", "D", "E"].map((dept) => ({ dept, shift: "Day" })))).toBe("A day, B day, C day and 2 more departments"));
});

describe("daySteps", () => {
  it("is done step by step when the day is clean", () => expect(daySteps(steps({}), { orders: 0, pieces: 0 }).map((x) => x.done)).toEqual([true, true, true, true]));
  it("calls nothing done on a day with no papers", () => expect(daySteps(steps({ papers: { expected: 0, received: 0, missing: [] }, rows: { look: 0, total: 0, kinds: [] } } as Partial<Steps>), { orders: 2, pieces: 5 }).map((x) => x.done)).toEqual([false, false, false, false]));
  it("leaves the handover open when its figures did not come", () => expect(daySteps(steps({}), null)[3]).toMatchObject({ done: false, figure: "Not known" }));
  it("does not call papers that could not be counted done", () => expect(daySteps(steps({ papers: null } as Partial<Steps>), null)[0]).toMatchObject({ done: false, figure: "Not known" }));
});
