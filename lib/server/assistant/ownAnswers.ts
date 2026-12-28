import "server-only";
import type { User } from "@prisma/client";
import type { AssistantAnswer, LineMade } from "@/lib/domain/assistant/answer";
import { OWED_SHIFTS } from "@/lib/domain/assistant/owed";
import { finishedSaid, type OwnAnswer } from "@/lib/domain/assistant/ownAnswers";
import { isoOf } from "@/lib/domain/dates";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { isProductLine, PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import { userCan } from "@/lib/server/access";
import { recordedDays } from "@/lib/server/tracking";
import { lateList } from "@/lib/server/ordersByStation";
import { listReports } from "@/lib/server/reports/store";
import { sourceRead } from "@/lib/server/reports/view";
import { morningOf } from "./morning";
import { owedShown } from "./owed";
import { deptsMade } from "@/lib/server/todayPage";

// The few answers that still come when the month's limit is over or the assistant's service refuses (#1375, #1420). The app
// writes them itself, in the parts an answer has, from the reads its pages use: no question goes out.

const LATE_MOST = 8, REPORT = "production";
const plain = (text: string, given?: AssistantAnswer["given"]): AssistantAnswer => ({ text, next: [], buttons: [], sources: [], orders: [], ...(given && { given }) });
// an English day among Arabic words is held together, or its parts change places
const dayWords = (d: string) => `\u2066${formatDayShort(d)}\u2069`;
const NONE = "مفيش إنتاج متسجل لسه.", NOT_HERE = "الحساب ده ما يشوفش الأرقام دي.";

export async function ownAnswer(user: User, what: OwnAnswer, /** The day a notice spoke of, where it is not the newest one. */ of?: string): Promise<AssistantAnswer> {
  if (what === "report") {
    const r = userCan(user, "report.read") ? (await listReports()).find((x) => x.slug === REPORT && x.spec) : null;
    return r ? plain("ملف الإكسيل جاهز.", [{ kind: "report", href: `/api/reports/run/${r.slug}`, title: r.title, note: "" }]) : plain("التقرير مش متاح للحساب ده.");
  }
  if (what === "morning") {
    const m = await morningOf(user);
    return m ? plain(`صباح الخير. ده ملخص الشغل، والإنتاج ليوم ${dayWords(m.day)}.`, [{ kind: "morning", of: m }]) : plain(NONE);
  }
  if (what === "owed") {
    const newest = of ? undefined : (await recordedDays())?.[0], day = of ?? (newest === undefined ? null : isoOf(newest)), owed = day && await owedShown(user.id, day);
    if (!owed) return plain(NONE);
    const n = owed.rows.reduce((s, r) => s + OWED_SHIFTS.filter((x) => r[x] === "missing").length, 0);
    return plain(n ? `ناقص ${formatFigure(n)} من ورق الأقسام يوم ${dayWords(owed.day)}.` : `ورق الأقسام كله وصل يوم ${dayWords(owed.day)}.`, [{ kind: "owed", day: owed.day }]);
  }
  if (what === "today") {
    const got = await sourceRead("lines", {});
    if (!got) return plain(NONE);
    const lines = got.rows.filter((r) => typeof r.line === "string" && isProductLine(r.line) && r.none !== "yes" && userCan(user, "tracker.read", r.line));
    if (!lines.length) return plain(NOT_HERE);
    const made = await deptsMade(got.args.day, lines.map((r) => r.line as ProductLine));
    const shown = lines.map((r): LineMade => ({ line: r.line as ProductLine, made: Number(r.madeOnDay ?? 0), target: Number(r.target) || null, depts: made?.get(r.line as ProductLine) ?? [] }));
    return plain(`اللي خلص كل مراحله لحد الدهان يوم ${dayWords(got.args.day)}، الشيفتين مع بعض.${made ? " وتحته كل قسم عمل إيه." : ""}\n\n${shown.map(finishedSaid).join("\n")}`, made ? [{ kind: "dayMade", day: got.args.day, lines: shown }] : undefined);
  }
  const seen = PRODUCT_LINES.filter((l) => userCan(user, "tracker.read", l)), some = seen.length < PRODUCT_LINES.length ? ` في ${seen.join(" و ")}` : "";
  if (!seen.length) return plain(NOT_HERE);
  const got = await sourceRead("orders", {}), late = got && await lateList(got.args.day);
  if (!got || !late) return plain(NONE);
  const mine = late.filter((o) => userCan(user, "tracker.read", o.line)), bom = new Map(got.rows.map((r) => [String(r.mo).toUpperCase(), String(r.bom ?? "")]));
  if (!mine.length) return plain(`مفيش أوردرات متأخرة${some} لحد يوم ${dayWords(got.args.day)}.`);
  const rows = mine.slice(0, LATE_MOST).map((o) => `| ${bom.get(o.mo.toUpperCase()) || o.mo} | ${o.mo} | ${o.line} | ${formatFigure(o.daysLate)} |`);
  return plain(`${mine.length === 1 ? "أوردر واحد متأخر" : `${formatFigure(mine.length)} أوردر متأخر`}${some} لحد يوم ${dayWords(got.args.day)}${mine.length > LATE_MOST ? "، ودول أكترهم تأخير" : ""}.\n\n| BoM | Order | Line | Days late |\n|---|---|---|---|\n${rows.join("\n")}`);
}
