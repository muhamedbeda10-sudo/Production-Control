"use client";

import { useSyncExternalStore } from "react";
import { askAssistant, changeAssistantTalk, stopAssistant } from "@/app/assistant/actions";
import type { AskShown, TalkShown } from "@/lib/server/assistant/talks";

// The conversation that is open, kept beside the pages (ADR 0142): it goes on while the person walks from page to page,
// and while the panel is closed. The server answers behind the page's back; here it is asked how far it is.

export interface Asked { question: string; more?: boolean; place: string; picked: string[]; pickedOf: number }
export interface Held { talk: number | null; asks: readonly AskShown[]; /** Being read from the server. */ opening: boolean }

const NOTHING: Held = { talk: null, asks: [], opening: false };
const LOST = "This did not reach the server. Check your connection and ask again.", GONE = "The answer did not come. Reload the page and open the conversation again.";
const EVERY = 900, AFTER_A_FAULT = 3000;

let held = NOTHING, timer = 0, sent = 0, stopAsked = false;
/** Moves on when another conversation is opened: what was asked for the one before is not put into it. */
let turn = 0;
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

function follow(id: number, wait = EVERY): void {
  const mine = turn;
  window.clearTimeout(timer);
  timer = window.setTimeout(async () => {
    const r = await read<AskShown>(`ask=${id}`);
    if (mine !== turn) return;
    if (r.ok) { put(id, r.data); if (r.data.state === "working") follow(id); }
    // the server is away for a moment (a release): the answer goes on being written, so it is asked again
    else if (r.status === 0 || r.status >= 500) follow(id, AFTER_A_FAULT);
    else set({ asks: held.asks.map((x) => (x.id === id ? failed(x, r.error) : x)) });
  }, wait);
}

export async function send(q: Asked): Promise<void> {
  if (isBusy(held) || held.opening) return;
  const mine = turn, id = --sent, one: AskShown = { id, question: q.question, more: !!q.more, state: "working", doing: "", why: null, error: "", answer: null, at: new Date().toISOString() };
  stopAsked = false;
  set({ asks: [...held.asks, one] });
  const r = await askAssistant({ talk: held.talk, more: false, ...q }).catch(() => ({ ok: false as const, error: LOST }));
  if (mine !== turn) return;
  if (!r.ok) return put(id, failed(one, r.error));
  put(id, r.data.ask);
  set({ talk: r.data.talk });
  if (stopAsked) await stopIt(); else follow(r.data.ask.id);
}

export async function stopIt(): Promise<void> {
  const last = held.asks.at(-1);
  if (last?.state !== "working") return;
  // not on the server yet: it is stopped as soon as it is
  if (last.id < 0) { stopAsked = true; return; }
  await stopAssistant({ id: last.id }).catch(() => null);
  follow(last.id, 0);
}

export function fresh(): void { turn++; window.clearTimeout(timer); set(NOTHING); }

/** Opens a conversation kept on the server; says why when it cannot. */
export async function openTalk(id: number): Promise<string | null> {
  const mine = ++turn;
  window.clearTimeout(timer);
  set({ talk: id, asks: [], opening: true });
  const r = await read<{ id: number; asks: AskShown[] }>(`talk=${id}`);
  if (mine !== turn) return null;
  if (!r.ok) { set(NOTHING); return r.error; }
  set({ asks: r.data.asks, opening: false });
  const last = r.data.asks.at(-1);
  if (last?.state === "working") follow(last.id, 0);
  return null;
}

export const readTalks = (words: string) => read<TalkShown[]>(`talks=${encodeURIComponent(words)}`);
export const readState = () => read<{ blocked: string | null; near: boolean; trouble: string }>("");
export const changeTalk = (c: { id: number; title?: string; pinned?: boolean; remove?: true }) => changeAssistantTalk(c).catch(() => ({ ok: false as const, error: LOST }));
