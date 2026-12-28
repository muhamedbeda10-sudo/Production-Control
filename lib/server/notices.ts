import "server-only";
import { generateRequestDetails, generateVAPIDKeys } from "web-push";
import { prisma } from "@/lib/db";
import { factoryClockHHMM, factoryDayISO } from "@/lib/domain/dates";
import { answerNotice, isPushAddress, isTime, morningNotice, noticesOf, papersNotice, SLOW_MS, type Notice, type NoticeSet } from "@/lib/domain/notices";
import { PHONE_PATH } from "@/lib/domain/phone";
import { NEW_PREFIX, NOTICES_KEY } from "@/lib/domain/userPrefs";
import { userCan } from "@/lib/server/access";
import { UserError } from "@/lib/server/errors";
import { logError } from "@/lib/server/errorLog";
import { engineDayOff, lastWorkingDayBefore } from "@/lib/server/tracking";
import { getUserPrefsByPrefix } from "@/lib/server/userPrefs";
import { morningOf } from "./assistant/morning";
import { owedShown } from "./assistant/owed";

// The notices on a person's phones (#1429, #1430, ADR 0149), over the browsers' own push services. What is sent is locked
// with the phone's own key, so the service in between carries it and cannot read it.

const DEVICES_MOST = 10, UNSEEN_DAYS = 30, SEND_MS = 15_000, KEPT_S = 4 * 3600;

/** The app's own pair of keys, made the first time they are asked for and never after. */
async function keys(): Promise<{ pub: string; priv: string }> {
  const read = () => prisma.appState.findUnique({ where: { id: 1 }, select: { pushPublic: true, pushPrivate: true } });
  let s = await read();
  if (!s?.pushPrivate) {
    const made = generateVAPIDKeys();
    // two that ask at once: the first pair stands
    await prisma.appState.updateMany({ where: { id: 1, pushPrivate: "" }, data: { pushPublic: made.publicKey, pushPrivate: made.privateKey } });
    s = await read();
  }
  if (!s?.pushPrivate) throw new Error("The app's state row is missing (run the migrations).");
  return { pub: s.pushPublic, priv: s.pushPrivate };
}
/** What a phone needs to ask its browser for an address. */
export const noticeKey = async (): Promise<string> => (await keys()).pub;

export interface PhoneAddress { endpoint: string; p256dh: string; auth: string }
/** Keeps this phone's address on the account, or moves it there from whoever used the phone before. `first`: it just said
 *  yes, so it is sent a notice there and then; the answer says whether that went. */
export async function keepPhone(userId: number, a: PhoneAddress, first: boolean, send: Sender = overTheNet): Promise<{ sent: boolean }> {
  if (!isPushAddress(a.endpoint)) throw new UserError("This browser gives no address the app can send to. Open the app in Chrome.");
  // one that says yes after the hour is not told of the day that began without it
  const now = new Date(), clock = factoryClockHHMM(now), set = await noticesOfUser(userId), past = (hour: string | null) => (hour !== null && clock >= hour ? factoryDayISO(now) : "");
  const d = await prisma.pushDevice.upsert({
    where: { endpoint: a.endpoint }, create: { userId, ...a, papersDay: past(set.papers), morningDay: past(set.morning) }, update: { userId, p256dh: a.p256dh, auth: a.auth, seenAt: now },
  });
  const over = await prisma.pushDevice.findMany({ where: { userId }, orderBy: { seenAt: "desc" }, skip: DEVICES_MOST, select: { id: true } });
  if (over.length) await prisma.pushDevice.deleteMany({ where: { id: { in: over.map((x) => x.id) } } });
  return { sent: first && (await sendTo([d], { title: "الإشعارات اشتغلت", body: "هتوصلك هنا الإجابات والورق الناقص وملخص الصبح.", url: PHONE_PATH, tag: "on" }, send)).took > 0 };
}
export const dropPhone = async (userId: number, endpoint: string): Promise<void> => { await prisma.pushDevice.deleteMany({ where: { userId, endpoint } }); };

export async function noticesOfUser(userId: number): Promise<NoticeSet> {
  const kept = (await getUserPrefsByPrefix(userId, `${NEW_PREFIX}${NOTICES_KEY}`, 1))[0]?.value;
  try { return noticesOf(kept && JSON.parse(kept)); } catch { return noticesOf(null); }
}

type Device = PhoneAddress & { id: number };
/** Hands one locked message to a push service; its answer's status. */
export type Sender = (to: string, message: { method: string; headers: Record<string, string>; body: Buffer }) => Promise<number>;
const overTheNet: Sender = async (to, m) => (await fetch(to, { method: m.method, headers: m.headers, body: new Uint8Array(m.body), redirect: "error", signal: AbortSignal.timeout(SEND_MS) })).status;

/** Sends one notice to these phones: how many took it, and the ones it can be tried on again. A phone that is gone (the app
 *  was taken off it) is forgotten. */
async function sendTo(devices: readonly Device[], notice: Notice, send: Sender): Promise<{ took: number; again: number[] }> {
  if (!devices.length) return { took: 0, again: [] };
  const { pub, priv } = await keys(), subject = process.env.APP_URL?.startsWith("https://") ? process.env.APP_URL : "https://localhost";
  const ends = await Promise.all(devices.map(async (d) => {
    try {
      const m = generateRequestDetails({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, JSON.stringify(notice), { vapidDetails: { subject, publicKey: pub, privateKey: priv }, TTL: KEPT_S, urgency: "high" });
      const status = await send(d.endpoint, { method: m.method, headers: Object.fromEntries(Object.entries(m.headers).filter(([k]) => k.toLowerCase() !== "content-length").map(([k, v]) => [k, String(v)])), body: m.body as Buffer });
      if (status === 404 || status === 410) { await prisma.pushDevice.deleteMany({ where: { id: d.id } }); return "gone"; }
      // the address is a secret of the phone: the log names the service's answer alone
      if (status >= 300) logError("a notice to a phone", new Error(`the push service answered ${status}`));
      return status < 300 ? "took" : status === 429 || status >= 500 ? "again" : "refused";
    } catch (e) {
      logError("a notice to a phone", new Error(e instanceof Error ? `${e.name} in sending` : "sending failed"));
      // no answer in time may be a notice that was taken: better missed than rung again every minute
      return e instanceof Error && e.name === "TimeoutError" ? "refused" : "again";
    }
  }));
  return { took: ends.filter((e) => e === "took").length, again: devices.filter((_, i) => ends[i] === "again").map((d) => d.id) };
}

const inUse = () => ({ seenAt: { gte: new Date(Date.now() - UNSEEN_DAYS * 86_400_000) } });

/** An answer asked for on a phone is ready: told when it is one that is waited for with the phone put away. Never throws. */
export async function tellAnswer(askId: number, send: Sender = overTheNet): Promise<void> {
  try {
    const a = await prisma.assistantAsk.findUnique({ where: { id: askId }, select: { question: true, place: true, files: true, state: true, answer: true, createdAt: true, doneAt: true, talkId: true, talk: { select: { userId: true, user: true } } } });
    if (!a || (a.state !== "done" && a.state !== "failed") || a.place.split("?")[0] !== PHONE_PATH || !a.talk.user.active || !userCan(a.talk.user, "assistant.use")) return;
    const files = Array.isArray(a.files) ? a.files.length : 0;
    if (!files && (a.doneAt ?? new Date()).getTime() - a.createdAt.getTime() < SLOW_MS) return;
    const devices = await prisma.pushDevice.findMany({ where: { userId: a.talk.userId, ...inUse() } });
    if (!devices.length || !(await noticesOfUser(a.talk.userId)).answer) return;
    await sendTo(devices, answerNotice({ talk: a.talkId, question: a.question, ok: a.state === "done", files, waiting: ((a.answer as { cards?: unknown[] } | null)?.cards ?? []).length }), send);
  } catch (e) { logError("telling a phone of an answer", e); }
}

const KINDS = [
  { field: "papersDay", hour: (s: NoticeSet) => s.papers, make: async (userId: number, now: Date) => { const day = await lastWorkingDayBefore(now), owed = day && await owedShown(userId, day); if (!owed) throw new Error("the papers could not be read"); return papersNotice(owed); } },
  { field: "morningDay", hour: (s: NoticeSet) => s.morning, make: async (userId: number, now: Date) => { const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } }), m = await morningOf(user, now); return m && morningNotice(m); } },
] as const;

/** Sends what is due now, each once a day to a phone, on the factory's working days. Asked every minute (clock.ts). */
export async function sendDue(now = new Date(), send: Sender = overTheNet): Promise<number> {
  const day = factoryDayISO(now), clock = factoryClockHHMM(now);
  const all = await prisma.pushDevice.findMany({ where: { ...inUse(), OR: [{ papersDay: { not: day } }, { morningDay: { not: day } }], user: { active: true } }, include: { user: true } });
  if (!all.length) return 0;
  let went = 0;
  for (const user of new Map(all.map((d) => [d.userId, d.user])).values()) {
    if (!userCan(user, "assistant.use")) continue;
    const set = await noticesOfUser(user.id);
    for (const k of KINDS) {
      const due = all.filter((d) => d.userId === user.id && d[k.field] !== day);
      if (!due.length || !isTime(k.hour(set), clock) || (await engineDayOff(now)) !== false) continue;
      // taken first, so that two servers in a change-over do not both send it
      const mine: typeof due = [];
      for (const d of due) if ((await prisma.pushDevice.updateMany({ where: { id: d.id, [k.field]: { not: day } }, data: { [k.field]: day } })).count) mine.push(d);
      if (!mine.length) continue;
      // what could not be read or sent is tried again the next minute, while its time lasts
      let again: number[] = [];
      try {
        const notice = await k.make(user.id, now), end = notice && await sendTo(mine, notice, send);
        if (end) { went += end.took; again = end.again; }
      } catch (e) { logError("a notice of the day", e); again = mine.map((d) => d.id); }
      for (const d of mine) if (again.includes(d.id)) await prisma.pushDevice.updateMany({ where: { id: d.id }, data: { [k.field]: d[k.field] } });
    }
  }
  return went;
}
