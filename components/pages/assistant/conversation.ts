"use client";

import { useSyncExternalStore } from "react";
import { askAssistant, changeAssistantTalk, decideAssistantCard, mendAssistantCard, stopAssistant, undoAssistantNoted } from "@/app/assistant/actions";
import type { Kept } from "@/lib/domain/assistant/kept";
import type { CardShown } from "@/lib/domain/assistant/changes";
import { newRows, paperIs, type RowEdit } from "@/lib/domain/assistant/records";
import type { SinceShown } from "@/lib/server/assistant/since";
import type { AskShown, AssistantState, TalkShown } from "@/lib/server/assistant/talks";
import { keepFiles } from "./files";

// The conversation that is open, kept beside the pages (ADR 0142): it goes on while the person walks from page to page,
// and while the panel is closed. The server answers behind the page's back; here it is asked how far it is.

/** Where a question was asked: the page, the rows ticked on it, and the files that go with it. */
export interface Where { place: string; picked: string[]; pickedOf: number; files?: readonly File[] }
export interface Held {
  talk: number | null; title: string; asks: readonly AskShown[];
  /** Being read from the server. */ opening: boolean;
  /** A question still being answered in another conversation: the server takes one at a time. */ away: number | null;
  /** What it may still do this month. */ month: Pick<AssistantState, "blocked" | "near" | "trouble"> | null;
  /** What moved on the orders since this person asked last. */ since: SinceShown | null;
  /** Papers being saved with one press (#1419): how far it is. */ saving: { done: number; of: number } | null;
}

const NOTHING: Held = { talk: null, title: "", asks: [], opening: false, away: null, month: null, since: null, saving: null };
const LOST = "This may not have reached the server. Check your connection and ask again.", GONE = "The answer did not come. Reload the page and open the conversation again.";
const NOT_STOPPED = "The connection is away, so it is not stopped yet. It stops once the connection is back.";
const EVERY = 900, AFTER_A_FAULT = 3000;

/** Why a card could not be made anew; null: it was. */
export type Mend = { error: string } | null;

let held = NOTHING, timer = 0, sent = 0;
/** Moves on when another conversation is opened: what was asked for the one before is not put into it. */
let turn = 0;
/** Questions to stop: one that is not on the server yet, or whose stop did not get there. */
const toStop = new Set<number>();
/** Where a question was asked that the server never took: it is asked again from there. */
const asked = new Map<number, Where>();
const readers = new Set<() => void>();
const set = (next: Partial<Held>) => { held = { ...held, ...next }; for (const f of readers) f(); };
const subscribe = (f: () => void) => { readers.add(f); return () => { readers.delete(f); }; };
export const useHeld = (): Held => useSyncExternalStore(subscribe, () => held, () => NOTHING);
export const isBusy = (h: Held): boolean => h.asks.at(-1)?.state === "working";

const put = (id: number, a: AskShown) => set({ asks: held.asks.map((x) => (x.id === id ? a : x)) });
const failed = (a: AskShown, error: string): AskShown => ({ ...a, state: "failed", doing: "", why: null, error });

const read = async <T,>(q: string): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> => {
  const r = await fetch(`/api/assistant?${q}`, { cache: "no-store" }).catch(() => null);
  if (!r) return { ok: false, status: 0, error: LOST };
  const body = await r.json().catch(() => null) as (T & { error?: string }) | null;
  return r.ok && body ? { ok: true, data: body } : { ok: false, status: r.status, error: body?.error ?? GONE };
};
/** Something under an answer that is read by itself. */
export const readApart = read;
type Talked = { id: number; title: string; asks: AskShown[] };
export const readTalks = (words: string) => read<TalkShown[]>(`talks=${encodeURIComponent(words)}`);
/** What it may still do this month: read when the panel opens, when an answer ended, and when the limit was changed. */
/** What it keeps of this person (#1384). */
export const readKept = () => read<Kept[]>("kept=1");
export const readMonth = () => read<AssistantState>("").then((r) => { if (r.ok) set({ month: r.data }); });

/** What moved on the orders: read when an empty conversation opens, on another page, and again by the person. Without it the panel opens as it did. */
export const readSince = () => read<{ since: SinceShown | null }>("since=1").then((r) => { set({ since: r.ok ? r.data.since : null }); });

/** The name a conversation got with its first answer, or by the person. */
const readTitle = async (): Promise<void> => {
  const id = held.talk;
  if (id === null) return;
  const r = await read<Talked>(`talk=${id}`);
  if (r.ok && held.talk === id) set({ title: r.data.title });
};

/** Asks how far a question is until it ended, in the open conversation or in the one that was left. */
function follow(id: number, wait = EVERY): void {
  window.clearTimeout(timer);
  timer = window.setTimeout(async () => {
    if (toStop.has(id) && await stopAssistant({ id }).then(() => true, () => false)) toStop.delete(id);
    const r = await read<AskShown>(`ask=${id}`);
    const going = r.ok ? r.data.state === "working" : r.status === 0 || r.status >= 500;
    if (r.ok) put(id, r.data);
    else if (!going) set({ asks: held.asks.map((x) => (x.id === id ? failed(x, r.error) : x)) });
    // the server is away for a moment (a release): the answer goes on being written, so it is asked again
    if (going) { if (held.away === id || held.asks.some((x) => x.id === id)) follow(id, r.ok ? EVERY : AFTER_A_FAULT); return; }
    toStop.delete(id);
    if (held.away === id) set({ away: null }); else void readTitle();
  }, wait);
}

/** The question still being answered in some conversation of this person. */
async function goingOn(): Promise<{ talk: number; ask: number } | null> {
  const all = await readTalks(""), busy = all.ok && all.data.find((t) => t.busy);
  if (!busy) return null;
  const t = await read<Talked>(`talk=${busy.id}`), last = t.ok ? t.data.asks.at(-1) : undefined;
  return last?.state === "working" ? { talk: busy.id, ask: last.id } : null;
}

const sending = (n: number, of: number): string => (of > 1 ? `Sending the files, ${n} of ${of} there` : "Sending the file");

/** `again`: a question asked before, sent with the page and the rows it was asked on. */
export async function send(q: { question: string; more?: boolean } & (Where | { again: number })): Promise<void> {
  if (isBusy(held) || held.opening || held.away !== null) return;
  const mine = turn, id = --sent, again = "again" in q ? q.again : null;
  const where: Where = "again" in q ? asked.get(q.again) ?? { place: "", picked: [], pickedOf: 0 } : { place: q.place, picked: q.picked, pickedOf: q.pickedOf, files: q.files };
  const one: AskShown = { id, question: q.question, files: (where.files ?? []).map((f) => f.name), more: !!q.more, state: "working", doing: where.files?.length ? sending(0, where.files.length) : "", why: null, error: "", answer: null, cards: [], at: new Date().toISOString() };
  asked.set(id, where);
  set({ asks: [...held.asks, one] });
  const { files, ...from } = where, talk = held.talk, kept = files?.length ? await keepFiles(files, (n) => { if (mine === turn && n < files.length) put(id, { ...one, doing: sending(n, files.length) }); }) : [];
  const r = typeof kept === "string" ? { ok: false as const, error: kept, code: "invalid" } : await askAssistant({ talk, question: q.question, more: one.more, ...from, files: kept, again: again !== null && again > 0 ? again : null }).catch(() => null);
  const here = mine === turn;
  if (!r?.ok) {
    toStop.delete(id);
    if (here) put(id, failed(one, r?.error ?? LOST)); else if (held.away === id) set({ away: null });
    // it may have been taken although its reply was lost, or another window is asking: that one is shown
    if (r && r.code !== "conflict") return;
    const on = await goingOn();
    if (!on || mine !== turn) return;
    if (!r) await openTalk(on.talk); else { set({ away: on.ask }); follow(on.ask); }
    return;
  }
  asked.delete(id);
  if (toStop.delete(id)) toStop.add(r.data.ask.id);
  if (here) { put(id, r.data.ask); set({ talk: r.data.talk }); } else if (held.away === id) set({ away: r.data.ask.id });
  follow(r.data.ask.id, toStop.has(r.data.ask.id) ? 0 : EVERY);
}

/** Stops the answer that is being written, here or in the conversation that was left; says why when it cannot yet. */
export async function stopIt(): Promise<string | null> {
  const last = held.asks.at(-1), id = last?.state === "working" ? last.id : held.away;
  if (id === null) return null;
  // not on the server yet: it is stopped as soon as it is
  if (id < 0) { toStop.add(id); return null; }
  const r = await stopAssistant({ id }).catch(() => null);
  if (!r) toStop.add(id);
  follow(id, 0);
  return r ? (r.ok ? null : r.error) : NOT_STOPPED;
}

const SAVING_EVERY = 1000, SAVING_MOST = 60;
/** A change still being saved when its answer was read: looked at until it says how it ended. */
async function settled(askId: number, cardId: number): Promise<CardShown | null> {
  for (let i = 0; i < SAVING_MOST; i++) {
    const now = await read<AskShown>(`ask=${askId}`), c = now.ok ? now.data.cards.find((x) => x.id === cardId) : undefined;
    if (c && c.state !== "busy") return c;
    // another card took its place: its rows were reviewed again
    if (now.ok && !c) { put(askId, now.data); return null; }
    if (!now.ok && i > 2) return null;
    await new Promise((f) => window.setTimeout(f, SAVING_EVERY));
  }
  return null;
}
/** `id`: the card it takes the place of. */
const swapCard = (id: number, c: CardShown) => set({ asks: held.asks.map((a) => (a.cards.some((x) => x.id === id) ? { ...a, cards: a.cards.map((x) => (x.id === id ? c : x)) } : a)) });
const putCard = (c: CardShown) => swapCard(c.id, c);
/** The person's press on a change it prepared; says why when it was not saved. */
export async function pressCard(card: CardShown, save: boolean): Promise<string | null> {
  if (card.state !== "waiting") return null;
  putCard({ ...card, state: "busy" });
  const r = await decideAssistantCard({ id: card.id, save }).catch(() => null);
  if (r?.ok) {
    swapCard(card.id, r.data);
    // the papers beside it may hold other rows back now
    if (card.paper) await besides(r.data);
    return r.data.error || null;
  }
  // it may have been saved although its reply was lost: the server says how it stands
  const on = held.asks.find((a) => a.cards.some((x) => x.id === card.id));
  const now = on && await settled(on.id, card.id);
  if (held.asks.some((a) => a.cards.some((x) => x.id === card.id))) putCard(now || card);
  if (now && now.state !== "waiting") return now.error || null;
  return r?.error ?? "The connection was lost. Look whether it says saved before you press again.";
}

/** The papers beside one that changed, as the server has them now; each stays with what was said of it. */
async function besides(one: CardShown): Promise<void> {
  const on = held.asks.find((a) => a.cards.some((x) => x.id === one.id));
  if (!on || on.cards.filter((c) => c.paper).length < 2) return;
  const now = await read<AskShown>(`ask=${on.id}`);
  if (now.ok) put(on.id, { ...now.data, cards: now.data.cards.map((c) => {
    const was = on.cards.find((x) => x.id === c.id);
    return c.id === one.id ? one : was && was.state !== "waiting" ? was : { ...c, error: c.error || was?.error || "" };
  }) });
}
/** Papers saved with one press, one after the other in their order (#1419). One whose figures moved with the one before comes
 *  back made anew: still clear, it is saved as it was asked; else it waits for a look. */
export async function pressPapers(cards: readonly CardShown[]): Promise<void> {
  if (held.saving) return;
  const mine = turn;
  set({ saving: { done: 0, of: cards.length } });
  // each by its place under its answer: a paper made anew behind another has another number there
  const places = cards.map((c) => { const on = held.asks.find((a) => a.cards.some((x) => x.id === c.id)); return { c, now: () => held.asks.find((a) => a.id === on?.id)?.cards[on!.cards.findIndex((x) => x.id === c.id)] }; });
  for (const [i, { c, now }] of places.entries()) {
    if (mine !== turn) break;
    // made anew it is still what was asked for when nothing on it asks for a look that was not seen
    const asked = (x: CardShown | undefined): x is CardShown => !!x && x.state === "waiting" && (x.id === c.id || (!!x.paper && (paperIs(x.paper) === "clear" || JSON.stringify(x.paper.rows) === JSON.stringify(c.paper?.rows)) && newRows(x.paper) > 0));
    const first = now();
    if (asked(first)) await pressCard(first, true);
    const anew = now();
    if (anew?.id !== first?.id && asked(anew)) await pressCard(anew, true);
    set({ saving: { done: i + 1, of: cards.length } });
  }
  set({ saving: null });
}

/** One thing it remembered under an answer, taken back; the words are why it was not. */
export async function undoNoted(ask: number, at: number): Promise<string | null> {
  const r = await undoAssistantNoted({ id: ask, at }).catch(() => null);
  if (!r?.ok) return r?.error ?? "This did not reach the server. Check your connection and try again.";
  put(ask, r.data);
  return null;
}

/** A row of a paper put right on its card, or taken out; none: its figures taken again. The card comes anew, or says why not. */
export async function mendCard(card: CardShown, edit: RowEdit | null, yes = false): Promise<Mend> {
  const r = await mendAssistantCard({ id: card.id, edit, yes }).catch(() => null);
  if (!r) return { error: "This did not reach the server. Check your connection and try again." };
  if (!r.ok) {
    // another card may stand in its place by now
    const on = held.asks.find((a) => a.cards.some((x) => x.id === card.id)), now = on && (await read<AskShown>(`ask=${on.id}`));
    if (now?.ok && !now.data.cards.some((x) => x.id === card.id)) put(on!.id, now.data);
    return { error: r.error };
  }
  swapCard(card.id, r.data);
  await besides(r.data);
  return null;
}

/** Leaves the open conversation: an answer being written in it goes on, and is followed. */
const leave = (next: Partial<Held>): number => {
  const last = held.asks.at(-1);
  set({ talk: null, title: "", asks: [], opening: false, away: last?.state === "working" ? last.id : held.away, ...next });
  return ++turn;
};
export function fresh(): void { leave({}); }

/** Opens a conversation kept on the server; says why when it cannot. */
export async function openTalk(id: number): Promise<string | null> {
  const mine = leave({ talk: id, opening: true });
  const r = await read<Talked>(`talk=${id}`);
  if (mine !== turn) return null;
  if (!r.ok) { set({ talk: null, opening: false }); return r.error; }
  const last = r.data.asks.at(-1), on = last?.state === "working" ? last.id : null;
  set({ title: r.data.title, asks: r.data.asks, opening: false, ...(on !== null && { away: null }) });
  if (on !== null) follow(on, 0);
  // a change still being saved when the conversation was left is looked at until it ended
  for (const a of r.data.asks) for (const c of a.cards) if (c.state === "busy") void settled(a.id, c.id).then((now) => { if (now) putCard(now); });
  return null;
}

/** Opened anew after a reload: an answer that is still being written is shown. */
export async function takeUp(): Promise<void> {
  if (held.talk !== null || held.asks.length || held.away !== null) return;
  const mine = turn, on = await goingOn();
  if (on && mine === turn && !held.asks.length) await openTalk(on.talk);
}

export async function changeTalk(c: { id: number; title?: string; pinned?: boolean; remove?: true }): Promise<string | null> {
  const r = await changeAssistantTalk(c).catch(() => null);
  if (!r?.ok) return r?.error ?? "This did not reach the server. Check your connection and try again.";
  if (c.id === held.talk) { if (c.remove) { turn++; set({ talk: null, title: "", asks: [], opening: false }); } else if (c.title) set({ title: c.title }); }
  return null;
}
