import { describe, expect, it } from "vitest";
import { askedWords, askMessage, besideWords, byState, FINS, reachedOn, standingOf, standsOf, stateWords, type AskFacts } from "./deptAsks";
import type { BoardRow } from "./orderBoard";

const facts = (x: Partial<AskFacts>): AskFacts => ({ qty: 20, doneAt: 10, due: "2026-12-28", ended: null, now: { done: 10, need: 40 }, today: "2026-12-27", over: false, papers: [], ...x });

describe("ADR 0146: how a request stands (R032)", () => {
  it("is open before its day, due today on it", () => {
    expect(standsOf(facts({}))).toEqual({ state: "open", came: 0, short: 20 });
    expect(standsOf(facts({ today: "2026-12-28", now: { done: 15, need: 40 } }))).toEqual({ state: "today", came: 5, short: 15 });
    // the night shift of its day still runs after midnight
    expect(standsOf(facts({ today: "2026-12-29" })).state).toBe("today");
  });
  it("closes by itself at what was done and what was asked, whenever that comes", () => {
    expect(standsOf(facts({ now: { done: 30, need: 40 } }))).toEqual({ state: "done", came: 20, short: 0 });
    expect(standsOf(facts({ now: { done: 40, need: 40 }, over: true, today: "2026-12-30", papers: ["Painting night"] }))).toEqual({ state: "done", came: 20, short: 0 });
    expect(standsOf(facts({ now: { done: 29, need: 40 } })).state).toBe("open");
    // the plan was lowered since: all of it is made
    expect(standsOf(facts({ now: { done: 25, need: 25 }, over: true }))).toEqual({ state: "done", came: 15, short: 5 });
  });
  it("is missed only when the day is over and its papers are in", () => {
    const late = { over: true, today: "2026-12-29", now: { done: 18, need: 40 } };
    expect(standsOf(facts({ ...late, papers: ["Painting night"] }))).toEqual({ state: "paper", came: 8, short: 12 });
    const s = standsOf(facts(late));
    expect(s).toEqual({ state: "missed", came: 8, short: 12 });
    expect(stateWords(s, "2026-12-28")).toBe("Missed, 12 short");
  });
  it("a voided paper opens it again, and never counts under nothing", () => expect(standsOf(facts({ now: { done: 6, need: 40 } }))).toEqual({ state: "open", came: 0, short: 20 }));
  it("an order out of the plan says so; what a person ended stays ended", () => {
    expect(standsOf(facts({ now: null })).state).toBe("gone");
    expect(standsOf(facts({ now: null, ended: "cancelled" })).state).toBe("cancelled");
    expect(standsOf(facts({ ended: "again", now: { done: 40, need: 40 } })).state).toBe("again");
  });
  it("a sentence is closed by hand alone", () => {
    const words = { qty: null, doneAt: null, now: null };
    expect(standsOf(facts(words)).state).toBe("open");
    expect(standsOf(facts({ ...words, today: "2026-12-28" })).state).toBe("today");
    expect(standsOf(facts({ ...words, today: "2026-12-29", over: true })).state).toBe("past");
    expect(standsOf(facts({ ...words, today: "2026-12-29" })).state).toBe("today"); // its night shift still runs
    expect(standsOf(facts({ ...words, ended: "done" })).state).toBe("done");
  });
});

const row = (mo: string, month: string, x: Partial<BoardRow> = {}) => ({ mo, months: [month], required: 40, cells: { TC: { need: 38, segments: [{ stage: "Cut", done: 30 }, { stage: "Painting", done: 8 }] }, DOOR: { need: 40, segments: [{ stage: "Punching", done: 12 }] } }, ...x }) as unknown as BoardRow;
describe("the figure a request follows", () => {
  const board = { rows: [row("1-A", "Dec 2026"), row("1-B", "Nov 2026"), row("1-B", "Dec 2026", { required: 5 })] };
  const at = { mo: "1-a", month: "Dec 2026", part: "TC", station: "Painting" as const };
  it("is the board's own, cutting under one name on the three lines", () => {
    expect(standingOf(board, at)).toEqual({ done: 8, need: 38 });
    expect(standingOf(board, { ...at, part: "DOOR", station: "Cut" })).toEqual({ done: 12, need: 40 });
  });
  it("follows an order moved to another month, never guesses between two", () => {
    expect(standingOf(board, { ...at, month: "Jan 2027" })).toEqual({ done: 8, need: 38 });
    expect(standingOf(board, { ...at, mo: "1-B", month: "Jan 2027" })).toBeNull();
  });
  it("has none where the step, the component or the order is not there", () => {
    expect(standingOf(board, { ...at, station: "Welding" })).toBeNull();
    expect(standingOf(board, { ...at, part: "TN" })).toBeNull();
    expect(standingOf({ rows: [row("1-A", "Dec 2026", { required: 0 })] }, at)).toBeNull();
  });
  it("fins are what the plan row has left of them", () => expect(standingOf(board, { ...at, part: FINS, station: "Welding" }, () => 25)).toEqual({ need: 40, done: 15 }));
});

describe("its words", () => {
  it("names the units as the lists do", () => {
    expect(askedWords({ qty: 22, part: "Top cover", words: "" })).toBe("22 top covers");
    expect(askedWords({ qty: 1, part: "Tank", words: "The small one" })).toBe("1 tank. The small one");
    expect(askedWords({ qty: null, part: "", words: "Send the drawing" })).toBe("Send the drawing");
  });
  it("say why it waits and when it came", () => {
    const x = { due: "2026-12-28", papers: ["Painting night of 28 Dec"], reached: "2026-12-29", reason: "" };
    expect(besideWords("paper", x)).toBe("Painting night of 28 Dec not in yet");
    expect(besideWords("paper", { ...x, papers: ["A", "B", "C", "D"] })).toBe("A, B and 2 more not in yet");
    expect(besideWords("done", x)).toMatch(/^Paper of 29 Dec.*, late$/);
    expect(besideWords("cancelled", { ...x, reason: "Order moved" })).toBe("Order moved");
  });
  it("make a message to pass on", () => {
    expect(askMessage({ to: "Painting", line: "TR", mo: "1-A", bom: "M1", what: "22 top covers", due: "2026-12-28", units: true, done: 8, need: 30 }).split("\n")).toEqual(["Painting, please", "BoM M1", "Order 1-A", "Needed: 22 top covers", expect.stringMatching(/^By the end of 28 Dec/), "Done so far: 8 of 30"]);
  });
  it("the day it was reached is the first of its recorded days", () => {
    expect(reachedOn([{ day: "2026-12-29", done: 31 }, { day: "2026-12-27", done: 12 }, { day: "2026-12-28", done: 30 }], 30)).toBe("2026-12-28");
    expect(reachedOn([{ day: "2026-12-28", done: 20 }], 30)).toBeNull();
  });
  it("what waits for somebody stands first, the missed on top", () => {
    const r = (id: number, state: Parameters<typeof byState>[0]["state"], due: string) => ({ id, state, due });
    expect([r(1, "done", "2026-12-20"), r(2, "open", "2026-12-30"), r(3, "missed", "2026-12-26"), r(4, "open", "2026-12-29"), r(5, "done", "2026-12-24")].sort(byState).map((x) => x.id)).toEqual([3, 4, 2, 5, 1]);
  });
});
