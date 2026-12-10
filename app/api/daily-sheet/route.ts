import Anthropic from "@anthropic-ai/sdk";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/server/auth";
import { aiStatusFor, aiVisibleFor, apiKeyOf } from "@/lib/server/ai/access";
import { AI_IMPORTS_OFF, aiImportsOn } from "@/lib/server/aiImports";
import { dailyOrders, dailyRightsOf, readDailyWorkbook, recordsAnything } from "@/lib/server/dailySheet";
import { getShiftHours } from "@/lib/server/data";
import { WorkbookRefused } from "@/lib/server/workbook";
import { dayRecordedRows, fileSeal, priorImports, sha256Hex } from "@/lib/server/importFiles";
import { AI_DENY_TEXT, NO_TOKENS, callUsage, costUsd } from "@/lib/domain/ai";
import { READ_BUSY_TEXT, reserveRead } from "@/lib/server/ai/chatReservation";
import { failedCall, requestChars } from "@/lib/server/ai/meter";
import { factoryDayISO } from "@/lib/domain/dates";
import { photoReadFailure, photoReadOutput } from "@/lib/domain/photoOutput";
import {
  DAILY_SHEET_FORMAT, DAILY_SHEET_MAX_BYTES, DAILY_SHEET_MODEL, dailyReadOfAi, dailySheetDigest, dailySheetPrompt, readDailySheet, type DailyRead,
} from "@/lib/domain/dailySheet";

// The daily production report uploaded on the Plan Tracker (both lines): the
// workbook read into the lines the popup shows (components/DailySheetImport.tsx)
// — by the app's own reader, or, with `ai=1`, by the AI (Opus), which also
// says what looks wrong and answers the person's question about the sheet.
// Nothing is written here: the popup's Save records through each stage's own
// rules (app/tracker/sheetActions.ts). The AI's read is counted on the person
// like a question (AiUsage), under the assistant's access and caps.
// The read also says whether this very file was saved from before — by the
// SHA-256 of its bytes (ImportFile) — and what the Daily log already holds on
// the report's day, so the popup shows what Save would add
// (lib/domain/importGuard.ts).

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const fail = (status: number, error: string) => Response.json({ error }, { status });
/** Room for the read's JSON answer. */
const MAX_TOKENS = 16_000;

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return fail(401, "You are not logged in — refresh the page.");
  const rights = dailyRightsOf(user);
  if (!recordsAnything(rights)) return fail(403, "You record no department, stage or shift log — ask the admin for its key.");

  let file: File, useAi: boolean, question: string;
  try {
    const fd = await request.formData();
    const f = fd.get("file");
    if (!(f instanceof File) || f.size === 0) return fail(400, "Choose the Excel file.");
    file = f;
    useAi = fd.get("ai") === "1";
    question = String(fd.get("question") ?? "").trim().slice(0, 1000);
  } catch {
    return fail(400, "The request could not be read — try again.");
  }
  if (file.size > DAILY_SHEET_MAX_BYTES) return fail(413, "The file is larger than 4 MB.");
  if (!/\.(xlsx|xlsm|xls)$/i.test(file.name)) return fail(400, "Send an Excel file (.xlsx, .xlsm or .xls).");
  // the AI read is a file read like the photos' and the plans': off unless AI_IMPORTS is on (lib/server/aiImports.ts)
  const filesOn = aiImportsOn();
  if (useAi && !filesOn) return fail(403, AI_IMPORTS_OFF);
  const bytes = await file.arrayBuffer();
  let sheets: Awaited<ReturnType<typeof readDailyWorkbook>>;
  try {
    sheets = await readDailyWorkbook(bytes);
  } catch (e) {
    return fail(400, e instanceof WorkbookRefused ? e.message : "Could not read the file — make sure it is a valid Excel file.");
  }
  if (!sheets) return fail(400, "Could not read the file — make sure it is a valid Excel file.");
  const sha256 = sha256Hex(bytes);

  const now = new Date();
  const todayISO = factoryDayISO(now);
  const [orders, hours, aiOpen] = await Promise.all([dailyOrders(), getShiftHours(), aiVisibleFor(user)]);
  const direct = readDailySheet(sheets, file.name);
  const prior = (await priorImports("daily-sheet", [sha256])).get(sha256) ?? [];
  const base = { orders, rights, todayISO, shiftHours: hours, aiOpen: aiOpen && filesOn, isAdmin: user.isAdmin, file: { sha256, seal: fileSeal(sha256, user.id), name: file.name.slice(0, 200), size: file.size, prior } };
  /** What the Daily log holds on the day the popup opens on. */
  const recordedOf = async (dayISO: string) => ({ dayISO, rows: await dayRecordedRows([dayISO]) });
  if (!useAi) return Response.json({ read: direct, by: "app", costUsd: 0, ...base, recorded: await recordedOf(direct.sheetDate ?? todayISO) });

  const status = await aiStatusFor(user);
  if (!status.ok) return fail(403, AI_DENY_TEXT[status.reason!]);
  const apiKey = apiKeyOf();
  if (!apiKey) return fail(503, "The server has no Claude API key — set ANTHROPIC_API_KEY on the server and restart the app.");

  const call = {
    model: DAILY_SHEET_MODEL,
    max_tokens: MAX_TOKENS,
    system: dailySheetPrompt({ todayISO, trOrders: orders.tr, lvOrders: orders.lv, direct, question }),
    // JSON back through the format — the model may not be forced to call a tool
    output_config: { format: DAILY_SHEET_FORMAT },
    messages: [{ role: "user" as const, content: `${dailySheetDigest(file.name, sheets)}\n\nRead this day's production and attendance.` }],
  };
  const chars = requestChars(call);
  // one read at a time per person, its cost reserved against the caps before it starts (lib/server/ai/chatReservation.ts)
  const place = await reserveRead({
    userId: user.id, model: DAILY_SHEET_MODEL,
    question: `📊 Daily sheet read: ${file.name.slice(0, 100)}${question ? ` — ${question.slice(0, 150)}` : ""}`,
    reserveUsd: costUsd(DAILY_SHEET_MODEL, { ...NO_TOKENS, inputTokens: Math.ceil(chars / 4), outputTokens: MAX_TOKENS / 2 }),
    check: () => aiStatusFor(user),
  });
  if ("busy" in place) return fail(429, READ_BUSY_TEXT);
  if ("deny" in place) return fail(403, AI_DENY_TEXT[place.deny]);
  const usage = place.usage;
  const startedAt = Date.now();
  let res: Anthropic.Message;
  try {
    const client = new Anthropic({ apiKey, maxRetries: 2, timeout: (maxDuration - 30) * 1000 });
    res = await client.messages.create(call);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("AI daily sheet read failed", e);
    // a call that timed out may have been answered (and billed): counted; one the API refused was not
    const spent = failedCall(e, { model: DAILY_SHEET_MODEL, maxTokens: MAX_TOKENS, requestChars: chars });
    await prisma.aiUsage.update({ where: { id: usage.id }, data: { calls: 1, ...spent.tokens, costUsd: spent.costUsd, error: msg.slice(0, 300), totalMs: Date.now() - startedAt, finishedAt: new Date() } }).catch(() => {});
    const status = e instanceof Anthropic.APIError ? e.status : undefined;
    return fail(502, photoReadFailure(status, msg).replace("read the photo", "read the sheet"));
  }
  const { tokens, costUsd: cost } = callUsage(res.usage, res.model, DAILY_SHEET_MODEL);
  const out = photoReadOutput(res);
  await prisma.aiUsage.update({
    where: { id: usage.id },
    data: { calls: 1, ...tokens, costUsd: cost, totalMs: Date.now() - startedAt, finishedAt: new Date(), ...(out ? {} : { error: res.stop_reason === "refusal" ? "declined" : "no read returned" }) },
  }).catch((e) => console.error("AI daily sheet: the usage could not be saved", e));
  if (!out) return fail(502, res.stop_reason === "refusal" ? "The AI declined to read this file." : res.stop_reason === "max_tokens" ? "The sheet is too long for one read — the app's own read stands." : "The AI's read could not be used — try again.");
  const read: DailyRead = dailyReadOfAi(out, todayISO);
  read.sheetDate ??= direct.sheetDate;
  return Response.json({ read, by: "ai", costUsd: cost, ...base, recorded: await recordedOf(read.sheetDate ?? todayISO) });
}
