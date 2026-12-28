"use client";

import { forgetShared } from "./shared";

// What a phone keeps of the conversation while the app is closed under the person: the words not sent yet, and which
// conversation was open. public/offline.html reads and writes the same words.

const DRAFT = "ask-draft", TALK = "ask-talk", TALK_MS = 3_600_000;
const kept = (key: string): string => { try { return localStorage.getItem(key) ?? ""; } catch { return ""; } };
const keep = (key: string, value: string) => { try { if (value) localStorage.setItem(key, value); else localStorage.removeItem(key); } catch { /* private mode: it is kept on the screen alone */ } };

export const draftKept = () => kept(DRAFT);
export const keepDraft = (words: string) => keep(DRAFT, words);
/** The conversation left open a short while ago; a phone closes an app by itself, and it opens where it was. */
export function talkKept(now = Date.now()): number | null {
  const [id, at] = kept(TALK).split("|").map(Number);
  return id > 0 && now - at < TALK_MS ? id : null;
}
export const keepTalk = (id: number | null, now = Date.now()) => keep(TALK, id === null ? "" : `${id}|${now}`);
/** Signed out: nothing of the person stays on the phone. */
export const forgetPhone = () => { keep(DRAFT, ""); keep(TALK, ""); void forgetShared(); };
