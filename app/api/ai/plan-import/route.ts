import Anthropic from "@anthropic-ai/sdk";
import { prisma } from "@/lib/db";
import { getCurrentUser, hasPerm } from "@/lib/server/auth";
import { aiStatusFor, apiKeyOf } from "@/lib/server/ai/access";
import { AI_IMPORTS_OFF, aiImportsOn } from "@/lib/server/aiImports";
import { planImportContext, readPlanWorkbook, runPlanImport } from "@/lib/server/planImport";
import { WorkbookRefused } from "@/lib/server/workbook";
import { priorImports, sha256Hex } from "@/lib/server/importFiles";
import { AI_DENY_TEXT, NO_TOKENS, callUsage, costUsd } from "@/lib/domain/ai";
import { READ_BUSY_TEXT, reserveRead } from "@/lib/server/ai/chatReservation";
import { failedCall, requestChars } from "@/lib/server/ai/meter";
import {
  PLAN_IMPORT_FORMAT, PLAN_IMPORT_MAX_BYTES, PLAN_IMPORT_MODEL, PLAN_KINDS, PLAN_KIND_LABEL, checkPlanTurns, planImportPrompt, planKindPerm,
  planReadFailure, planReadOutput, resolvePlanRead, workbookDigest,
} from "@/lib/domain/planImport";

// The plan import's AI read (on the Orders Registry): the Excel file and the conversation so
// far go to Claude, which says which plan the file is and asks what it cannot
// tell. When nothing is open, the import is run as a DRY RUN through the
// app's own importer and its report comes back — nothing is written here; the
// page's Import button does that (app/orders/importActions.ts). The assistant's
// access and caps hold, and the read is counted on the person (AiUsage).
// A file already imported — the same bytes, by their SHA-256 (ImportFile) —
// is not read again unasked: the page is told who imported it and when, and
// reads it again only when the planner says so (`again`).

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const fail = (status: number, error: string) => Response.json({ error }, { status });
/** Room for the read's JSON answer. */
const MAX_TOKENS = 2_000;

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return fail(401, "You are not logged in — refresh the page.");
  if (!aiImportsOn()) return fail(403, AI_IMPORTS_OFF);
  // the import page is the admins'; each kind of plan then needs its own import key
  if (!user.isAdmin || !PLAN_KINDS.some((k) => hasPerm(user, planKindPerm(k)))) return fail(403, "You may not import plans — ask the owner for the import key.");

  let file: File, turnsRaw: unknown, again: boolean;
  try {
    const fd = await request.formData();
    const f = fd.get("file");
    if (!(f instanceof File) || f.size === 0) return fail(400, "Choose an Excel file.");
    file = f;
    turnsRaw = JSON.parse(String(fd.get("turns") ?? "[]"));
    again = fd.get("again") === "1";
  } catch {
    return fail(400, "The request could not be read — try again.");
  }
  if (file.size > PLAN_IMPORT_MAX_BYTES) return fail(413, "The file is larger than 4 MB.");
  if (!/\.(xlsx|xlsm|xls)$/i.test(file.name)) return fail(400, "Send an Excel file (.xlsx, .xlsm or .xls).");
  const turns = checkPlanTurns(turnsRaw);
  if (!turns) return fail(400, "The conversation is too long or out of order — start again with the file.");

  const buffer = await file.arrayBuffer();
  let book: Awaited<ReturnType<typeof readPlanWorkbook>>;
  try {
    book = await readPlanWorkbook(buffer);
  } catch (e) {
    return fail(400, e instanceof WorkbookRefused ? e.message : "Could not read the file — make sure it is a valid Excel file.");
  }
  if (!book) return fail(400, "Could not read the file — make sure it is a valid Excel file.");
  // the same file, already imported: said before the AI is asked anything
  if (!again) {
    const sha256 = sha256Hex(buffer);
    const prior = (await priorImports("plan", [sha256])).get(sha256) ?? [];
    if (prior.length > 0) return Response.json({ duplicate: prior });
  }

  const status = await aiStatusFor(user);
  if (!status.ok) return fail(403, AI_DENY_TEXT[status.reason!]);
  const apiKey = apiKeyOf();
  if (!apiKey) return fail(503, "The server has no Claude API key — set ANTHROPIC_API_KEY on the server and restart the app.");

  const ctx = await planImportContext();
  const call = {
    model: PLAN_IMPORT_MODEL,
    max_tokens: MAX_TOKENS,
    system: planImportPrompt(ctx),
    // JSON back through the format — the model may not be forced to call a tool
    output_config: { format: PLAN_IMPORT_FORMAT },
    messages: [
      { role: "user" as const, content: `${workbookDigest(file.name, book.sheets)}\n\nWhich plan is this file, and what is still open?` },
      ...turns.map((t) => ({ role: t.role, content: t.text })),
    ],
  };
  const chars = requestChars(call);

  // one read at a time per person, its cost reserved against the caps before it starts (lib/server/ai/chatReservation.ts)
  const place = await reserveRead({
    userId: user.id, model: PLAN_IMPORT_MODEL,
    question: `📥 Plan import read: ${file.name.slice(0, 120)}${turns.length ? ` (answer ${turns.length / 2})` : ""}`,
    reserveUsd: costUsd(PLAN_IMPORT_MODEL, { ...NO_TOKENS, inputTokens: Math.ceil(chars / 4), outputTokens: MAX_TOKENS }),
    check: () => aiStatusFor(user),
  });
  if ("busy" in place) return fail(429, READ_BUSY_TEXT);
  if ("deny" in place) return fail(403, AI_DENY_TEXT[place.deny]);
  const usage = place.usage;
  const startedAt = Date.now();
  let res: Anthropic.Message;
  try {
    const client = new Anthropic({ apiKey, maxRetries: 2, timeout: (maxDuration - 60) * 1000 });
    res = await client.messages.create(call);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("AI plan import read failed", e);
    // a call that timed out may have been answered (and billed): counted; one the API refused was not
    const spent = failedCall(e, { model: PLAN_IMPORT_MODEL, maxTokens: MAX_TOKENS, requestChars: chars });
    await prisma.aiUsage.update({ where: { id: usage.id }, data: { calls: 1, ...spent.tokens, costUsd: spent.costUsd, error: msg.slice(0, 300), totalMs: Date.now() - startedAt, finishedAt: new Date() } }).catch(() => {});
    const status = e instanceof Anthropic.APIError ? e.status : undefined;
    return fail(502, planReadFailure(status, msg));
  }
  const { tokens, costUsd: cost } = callUsage(res.usage, res.model, PLAN_IMPORT_MODEL);
  const read = planReadOutput(res);
  await prisma.aiUsage.update({
    where: { id: usage.id },
    data: { calls: 1, ...tokens, costUsd: cost, totalMs: Date.now() - startedAt, finishedAt: new Date(), ...(read ? {} : { error: res.stop_reason === "refusal" ? "declined" : "no read returned" }) },
  }).catch((e) => console.error("AI plan import: the usage could not be saved", e));
  if (!read) return fail(502, res.stop_reason === "refusal" ? "The AI declined to read this file." : "The AI's read could not be used — try again.");

  try {
    // the model's own JSON, kept by the page as its turn in the conversation
    const reply = JSON.stringify(read);
    const { params, questions } = resolvePlanRead(read, book.sheetNames, ctx.todayISO);
    if (!params) return Response.json({ reply, understood: read.understood, questions, params: null, outcome: null, costUsd: cost });
    if (!hasPerm(user, planKindPerm(params.kind))) {
      return Response.json({ reply, understood: read.understood, questions: [], params, outcome: null, denied: `You may not import the ${PLAN_KIND_LABEL[params.kind]} — ask the owner for its import key.`, costUsd: cost });
    }
    // the dry run: what the import would do, through the importer itself
    const outcome = await runPlanImport(buffer, params, { preview: true });
    return Response.json({ reply, understood: read.understood, questions: [], params, outcome, costUsd: cost });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("AI plan import: the dry run failed", e);
    await prisma.aiUsage.update({ where: { id: usage.id }, data: { error: msg.slice(0, 300) } }).catch(() => {});
    return fail(502, planReadFailure(undefined, msg));
  }
}
