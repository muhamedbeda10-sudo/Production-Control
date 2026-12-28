import "server-only";
import { NOTICE_HOUR, type NoticeSet } from "@/lib/domain/notices";
import { NEW_PREFIX, NOTICES_KEY } from "@/lib/domain/userPrefs";
import { UserError } from "@/lib/server/errors";
import { noticesOfUser } from "@/lib/server/notices";
import { saveUserPrefOf } from "@/lib/server/userPrefs";
import { proposeTool } from "../actions";
import type { ActionDef } from "./types";

// Which notices the account's phones get and when (#1429, #1430), changed by words. Turning a phone itself on is a press on
// that phone: its browser asks the person.

type NoticesIn = Partial<NoticeSet>;
const HOUR = { type: "string", maxLength: 5, description: "\"HH:MM\", the factory's time (Riyadh), or \"off\"" } as const;
const said = (v: string | null | boolean) => (v === null || v === false ? "off" : v === true ? "on" : v);
const LABEL: Record<keyof NoticeSet, string> = { answer: "An answer or papers are ready", papers: "Papers still missing", morning: "Morning summary" };

const noticesCard: ActionDef<NoticesIn> = {
  name: "propose_notices", title: "Set the notices of the phone", access: "assistant.use", screens: [],
  description: "PROPOSE which notices come to this account's phones and at what hour: answer = an answer that took a while is ready (true / false); papers = the hour the last working day's missing papers are told; morning = the hour of the morning's summary (what was made, what is late, what is missing); an hour is \"HH:MM\" in Riyadh, or \"off\". Send only what changes. They come on working days, once a day, and only to a phone where the person turned them on in its own menu (Notices on this phone). It changes nothing by itself: it shows the person an approval card; saved only when they tap Approve.",
  schema: { type: "object", additionalProperties: false, properties: { answer: { type: "boolean" }, papers: HOUR, morning: HOUR } },
  parse(raw) {
    const out: NoticesIn = {};
    if (raw.answer !== undefined) { if (typeof raw.answer !== "boolean") return "answer is true or false"; out.answer = raw.answer; }
    for (const k of ["papers", "morning"] as const) {
      const v = raw[k];
      if (v === undefined) continue;
      if (v !== "off" && !(typeof v === "string" && NOTICE_HOUR.test(v))) return `${k} is an hour, "07:00", or "off"`;
      out[k] = v === "off" ? null : v as string;
    }
    return Object.keys(out).length ? out : "say what changes: answer, papers or morning";
  },
  async prepare(i, ctx) {
    const was = await noticesOfUser(ctx.user.id), next = { ...was, ...i };
    const moved = (Object.keys(LABEL) as (keyof NoticeSet)[]).filter((k) => next[k] !== was[k]);
    if (!moved.length) return "The notices are set so already: nothing to change.";
    return { title: "Set the notices of the phone", summary: "On this account's phones that have them on.", changes: moved.map((k) => ({ label: LABEL[k], before: said(was[k]), after: said(next[k]) })), risk: "low", snapshot: { was: JSON.stringify(was) } };
  },
  async execute(i, by, snapshot) {
    const was = await noticesOfUser(by.id);
    if (JSON.stringify(was) !== snapshot.was) throw new UserError("The notices were set since this was made: propose it again.", "stale");
    const next = { ...was, ...i };
    await saveUserPrefOf(by.id, `${NEW_PREFIX}${NOTICES_KEY}`, JSON.stringify(next));
    return `The notices are set: ${(Object.keys(LABEL) as (keyof NoticeSet)[]).map((k) => `${LABEL[k].toLowerCase()} ${said(next[k])}`).join(", ")}.`;
  },
};

export const NOTICE_TOOLS = [proposeTool(noticesCard)] as const;
