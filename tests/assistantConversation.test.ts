import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AskShown } from "@/lib/server/assistant/talks";

// The open conversation beside the pages (#1330): what happens when the person goes on before the server answered.

const actions = vi.hoisted(() => ({ askAssistant: vi.fn(), stopAssistant: vi.fn(), decideAssistantCard: vi.fn(), changeAssistantTalk: vi.fn() }));
vi.mock("@/app/assistant/actions", () => actions);
let now: { talk: number | null; title: string; asks: readonly AskShown[]; away: number | null };
vi.mock("react", async (real) => ({ ...(await real<typeof import("react")>()), useSyncExternalStore: (_: unknown, get: () => typeof now) => get() }));

const row = (id: number, a: Partial<AskShown> = {}): AskShown => ({ id, question: "q", files: [], more: false, state: "working", doing: "", why: null, error: "", answer: null, cards: [], at: "", ...a });
const where = { place: "/orders", picked: ["Order: 71001"], pickedOf: 1 };
/** What the server has: the state of each question, and the conversations. */
let asks: Record<number, AskShown>, talks: { id: number; title: string; asks: number[] }[];
let c: typeof import("@/components/pages/assistant/conversation");
const look = () => { now = c.useHeld(); return now; };
const pass = (ms = 1000) => vi.advanceTimersByTimeAsync(ms);

beforeEach(async () => {
  vi.useFakeTimers(); vi.stubGlobal("window", globalThis); vi.resetModules(); vi.clearAllMocks();
  asks = {}; talks = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const q = new URL(url, "http://app").searchParams, talk = talks.find((t) => t.id === Number(q.get("talk")));
    const body = q.has("ask") ? asks[Number(q.get("ask"))] : q.has("talks") ? talks.map((t) => ({ id: t.id, title: t.title, pinned: false, at: "", busy: t.asks.some((a) => asks[a].state === "working") })) : talk && { ...talk, asks: talk.asks.map((a) => asks[a]) };
    return Response.json(body);
  }));
  actions.stopAssistant.mockImplementation(async ({ id }: { id: number }) => { asks[id] = { ...asks[id], state: "stopped" }; return { ok: true }; });
  actions.askAssistant.mockImplementation(async () => { asks[5] = row(5); talks = [{ id: 1, title: "Late orders", asks: [5] }]; return { ok: true, data: { talk: 1, ask: asks[5] } }; });
  c = await import("@/components/pages/assistant/conversation");
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const CARD = { id: 9, title: "Stop on a machine", changes: [], state: "waiting" as const, save: "Record the stop", error: "" };
describe("a change it prepared", () => {
  const open = async () => { asks[5] = row(5, { state: "done", cards: [CARD] }); talks = [{ id: 1, title: "x", asks: [5] }]; await c.openTalk(1); return look().asks[0].cards[0]; };
  it("is saved by the press, once", async () => {
    let done!: (r: unknown) => void;
    actions.decideAssistantCard.mockImplementation(() => new Promise((ok) => { done = ok; }));
    const pressed = c.pressCard(await open(), true), busy = look().asks[0].cards[0];
    expect(busy.state).toBe("busy");
    expect(await c.pressCard(busy, true)).toBeNull();
    done({ ok: true, data: { ...CARD, state: "done" } });
    expect(await pressed).toBeNull();
    expect(look().asks[0].cards[0].state).toBe("done");
    expect(actions.decideAssistantCard).toHaveBeenCalledTimes(1);
  });
  it("whose reply was lost shows how it stands on the server", async () => {
    actions.decideAssistantCard.mockRejectedValue(new Error("lost"));
    const card = await open();
    asks[5] = row(5, { state: "done", cards: [{ ...CARD, state: "done" }] });
    expect(await c.pressCard(card, true)).toBeNull(); // saved: nothing to warn of
    expect(look().asks[0].cards[0].state).toBe("done");
    asks[5] = row(5, { state: "done", cards: [CARD] });
    expect(await c.pressCard(await open(), true)).toMatch(/connection was lost/);
    expect(look().asks[0].cards[0].state).toBe("waiting");
  });
  it("still being saved when its conversation is opened again is looked at until it ended", async () => {
    asks[5] = row(5, { state: "done", cards: [{ ...CARD, state: "busy" }] }); talks = [{ id: 1, title: "x", asks: [5] }];
    await c.openTalk(1);
    asks[5] = row(5, { state: "done", cards: [{ ...CARD, state: "done" }] });
    await pass(1500);
    expect(look().asks[0].cards[0].state).toBe("done");
  });
  it("still being saved when its reply was lost is looked at until it ended", async () => {
    actions.decideAssistantCard.mockRejectedValue(new Error("lost"));
    const card = await open();
    asks[5] = row(5, { state: "done", cards: [{ ...CARD, state: "busy" }] });
    const pressed = c.pressCard(card, true);
    await pass(1500);
    expect(look().asks[0].cards[0].state).toBe("busy");
    asks[5] = row(5, { state: "done", cards: [{ ...CARD, state: "done" }] });
    await pass(1500);
    await pressed;
    expect(look().asks[0].cards[0].state).toBe("done");
  });
});

const ask5 = (a: Partial<AskShown>) => row(5, a);
describe("papers saved with one press (#1419)", () => {
  const row = (looks: string[] = [], held?: string) => ({ kind: "production" as const, at: 0, cells: {}, looks, ...(held && { held }) });
  const paper = (id: number, rows: object[], state = "waiting") => ({ ...CARD, id, state, paper: { day: "2026-12-08", shift: "Day", rows } }) as unknown as import("@/lib/domain/assistant/changes").CardShown;
  const open = async (cards: ReturnType<typeof paper>[]) => { asks[5] = ask5({ state: "done", cards }); talks = [{ id: 1, title: "x", asks: [5] }]; await c.openTalk(1); return look().asks[0].cards; };
  const pressed = () => actions.decideAssistantCard.mock.calls.map(([x]) => (x as { id: number }).id);
  it("are saved one after the other, and one that failed does not stop the rest", async () => {
    actions.decideAssistantCard.mockImplementation(async ({ id }: { id: number }) => ({ ok: true, data: paper(id, [row()], id === 2 ? "failed" : "done") }));
    await c.pressPapers(await open([paper(1, [row()]), paper(2, [row()]), paper(3, [row()])]));
    expect(pressed()).toEqual([1, 2, 3]);
    expect(look().asks[0].cards.map((x) => x.state)).toEqual(["done", "failed", "done"]);
  });
  it("made anew behind the one before are saved once more only while they are clear", async () => {
    const made: Record<number, ReturnType<typeof paper>> = { 1: paper(11, [row()]), 2: paper(12, [row(["look at it"])]), 3: paper(13, [row([], "on another paper")]) };
    actions.decideAssistantCard.mockImplementation(async ({ id }: { id: number }) => {
      const data = made[id] ?? paper(id, [row()], "done");
      asks[5] = { ...asks[5], cards: asks[5].cards.map((x) => (x.id === id ? data : x)) };
      return { ok: true, data };
    });
    await c.pressPapers(await open([paper(1, [row()]), paper(2, [row()]), paper(3, [row()])]));
    expect(pressed()).toEqual([1, 11, 2, 3]);
    expect(look().asks[0].cards.map((x) => [x.id, x.state])).toEqual([[11, "done"], [12, "waiting"], [13, "waiting"]]);
  });
});

describe("papers beside one that changed (#1419)", () => {
  const paper = (id: number, held?: string, state = "waiting") => ({ ...CARD, id, state, paper: { day: "2026-12-08", shift: "Day", rows: [{ kind: "production", at: 0, cells: {}, looks: [], ...(held && { held }) }] } }) as unknown as import("@/lib/domain/assistant/changes").CardShown;
  const open = async () => { asks[5] = ask5({ state: "done", cards: [paper(1), paper(2, "on a.jpg beside it")] }); talks = [{ id: 1, title: "x", asks: [5] }]; await c.openTalk(1); return look().asks[0].cards; };
  it("stand as the server has them once it is left, and are saved in the same press by their new number", async () => {
    const [a, b] = await open();
    actions.decideAssistantCard.mockImplementation(async ({ id, save }: { id: number; save: boolean }) => {
      const data = paper(id, undefined, save ? "done" : "discarded");
      asks[5] = ask5({ state: "done", cards: save ? [paper(1, undefined, "discarded"), data] : [data, paper(22)] });
      return { ok: true, data };
    });
    await c.pressCard(a, false);
    expect(look().asks[0].cards.map((x) => [x.id, x.state])).toEqual([[1, "discarded"], [22, "waiting"]]);
    expect(b.id).toBe(2);
    await c.pressPapers(look().asks[0].cards.slice(1));
    expect(look().asks[0].cards.map((x) => [x.id, x.state])).toEqual([[1, "discarded"], [22, "done"]]);
  });
});

describe("the open conversation", () => {
  it("follows a question to its answer, and takes the name it got", async () => {
    await c.send({ question: "q", ...where });
    expect(look()).toMatchObject({ talk: 1, asks: [{ id: 5, state: "working" }] });
    asks[5] = row(5, { state: "done" });
    await pass();
    expect(look()).toMatchObject({ title: "Late orders", asks: [{ id: 5, state: "done" }] });
  });

  it("is left while it is being answered: the new one stays empty and waits for the other", async () => {
    await c.send({ question: "q", ...where });
    c.fresh();
    await pass();
    expect(look()).toMatchObject({ talk: null, asks: [], away: 5 });
    await c.send({ question: "another", ...where });
    expect(actions.askAssistant).toHaveBeenCalledTimes(1);
    asks[5] = row(5, { state: "done" });
    await pass();
    expect(look().away).toBeNull();
  });

  it("stops a question that was stopped and left before the server took it", async () => {
    let take = (): void => {};
    actions.askAssistant.mockImplementation(() => new Promise((f) => { take = () => { asks[5] = row(5); f({ ok: true, data: { talk: 1, ask: asks[5] } }); }; }));
    const sent = c.send({ question: "q", ...where });
    await c.stopIt();
    c.fresh();
    take();
    await sent; await pass();
    expect(actions.stopAssistant).toHaveBeenCalledWith({ id: 5 });
    expect(look()).toMatchObject({ asks: [], away: null });
  });

  it("shows the answer of a question whose reply was lost", async () => {
    actions.askAssistant.mockImplementation(async () => { asks[5] = row(5); talks = [{ id: 1, title: "T", asks: [5] }]; throw new Error("network"); });
    await c.send({ question: "q", ...where });
    expect(look()).toMatchObject({ talk: 1, asks: [{ id: 5, state: "working" }], away: null });
  });

  it("asks a question again with the page and the rows it had", async () => {
    actions.askAssistant.mockResolvedValueOnce({ ok: false, error: "no", code: "error" });
    await c.send({ question: "q", ...where });
    const lost = look().asks[0];
    expect(lost).toMatchObject({ state: "failed", error: "no" });
    await c.send({ question: "q", again: lost.id });
    expect(actions.askAssistant).toHaveBeenLastCalledWith(expect.objectContaining({ ...where, again: null }));
    asks[5] = row(5, { state: "done" });
    await pass();
    await c.send({ question: "q", again: 5 });
    expect(actions.askAssistant).toHaveBeenLastCalledWith(expect.objectContaining({ again: 5 }));
  });

  it("stops once the connection is back, and says so meanwhile", async () => {
    await c.send({ question: "q", ...where });
    actions.stopAssistant.mockRejectedValueOnce(new Error("network"));
    expect(await c.stopIt()).toMatch(/not stopped yet/);
    await pass();
    expect(look().asks[0].state).toBe("stopped");
  });
});
