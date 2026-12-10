import Anthropic from "@anthropic-ai/sdk";
import * as XLSX from "xlsx";
import { prisma } from "@/lib/db";
import { getCurrentUser, hasPerm, hiddenTabsOf } from "@/lib/server/auth";
import { AI_IMPORTS_OFF, aiImportsOn } from "@/lib/server/aiImports";
import { aiStatusFor, apiKeyOf } from "@/lib/server/ai/access";
import { fileSeal, priorImports, sha256Hex } from "@/lib/server/importFiles";
import { trackingInputs } from "@/lib/server/tracking";
import { paperExt, storePaper } from "@/lib/server/uploads";
import { WorkbookRefused, readWorkbook } from "@/lib/server/workbook";
import { AI_DENY_TEXT, NO_TOKENS, addTokens, costUsd, type AiTokens } from "@/lib/domain/ai";
import { usageTokens } from "@/lib/server/ai/agent";
import { factoryDayISO, pastDayOr } from "@/lib/domain/dates";
import { canSeePath } from "@/lib/domain/tabs";
import { PHOTO_READ_MODEL as MODEL, isPhotoMediaType, photoReadFailure, photoReadOutput, type PhotoMediaType } from "@/lib/domain/photoOutput";
import { INTAKE_PERM, SHIFT_NAMES, alreadyIn, attCells, cleanRead, intakeFormat, logCells, intakePrompt, intakeVocab, logExamples, machineExamples, sortRead, type AttDraft, type LogDraft, type ShiftName } from "@/lib/tracking/intake";

// The production report's AI intake (Beda 09-12): the papers uploaded (photos, Excel files, PDFs) are read by the AI
// into production (Log) and attendance rows, in the sheet's own columns and lists. This route only READS: the person
// checks every row in the review and records them with Confirm (app/report/intakeActions.ts). Each file is read on its
// own, side by side; one failing leaves the others standing. What a read costs is counted on the person (AiUsage).

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const MAX_BODY = 40_000_000;
const MAX_FILES = 20; // every paper of a day at once (Beda 09-12: drop them all, the app sorts them)
const MAX_TEXT = 300_000; // an Excel file's CSV, at most
type Kind = "image" | "pdf" | "sheet";

const fail = (status: number, error: string) => Response.json({ error }, { status });

function kindOf(name: string, type: string): Kind | null {
  if (isPhotoMediaType(type)) return "image";
  if (type === "application/pdf" || /\.pdf$/i.test(name)) return "pdf";
  if (/\.(xlsx|xlsm|xls|csv)$/i.test(name)) return "sheet";
  return null;
}

/** An Excel / CSV file as text the AI reads: every sheet as CSV, under its name. */
async function sheetText(name: string, bytes: Buffer): Promise<string> {
  const wb = await readWorkbook(bytes, { cellDates: true });
  const parts = wb.SheetNames.map((s) => {
    const csv = XLSX.utils.sheet_to_csv(wb.Sheets[s], { blankrows: false, dateNF: "yyyy-mm-dd" });
    return csv.trim() ? `### Sheet "${s}"\n${csv}` : "";
  }).filter(Boolean);
  const text = `File "${name}"\n\n${parts.join("\n\n")}`;
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}\n[... cut: the file is longer]` : text;
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return fail(401, "You are not logged in: refresh the page.");
  if (!canSeePath(hiddenTabsOf(user), "/report") || !hasPerm(user, INTAKE_PERM)) return fail(403, "Recording papers on the production report is not among your rights.");
  if (!aiImportsOn()) return fail(403, AI_IMPORTS_OFF);
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return fail(413, "The files are too large: send fewer at once.");

  let files: { name: string; kind: Kind; mediaType: string; data: string; sha256: string; size: number }[];
  let dayISO: string, shift: ShiftName | "";
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY) return fail(413, "The files are too large: send fewer at once.");
    const body = JSON.parse(raw) as { files?: unknown; day?: unknown; shift?: unknown };
    if (!Array.isArray(body.files) || body.files.length === 0) return fail(400, "Pick a file.");
    if (body.files.length > MAX_FILES) return fail(400, `At most ${MAX_FILES} files at once.`);
    dayISO = pastDayOr(typeof body.day === "string" ? body.day : null, factoryDayISO(new Date()));
    shift = SHIFT_NAMES.find((s) => s === body.shift) ?? "";
    files = body.files.map((x) => {
      const o = (x ?? {}) as { name?: unknown; type?: unknown; data?: unknown; size?: unknown };
      const name = String(o.name ?? "file").slice(0, 200), type = String(o.type ?? "");
      const kind = kindOf(name, type);
      if (!kind || typeof o.data !== "string" || !o.data || !/^[A-Za-z0-9+/=]+$/.test(o.data)) throw new Error(`${name}: not a photo, Excel file or PDF`);
      // the file's hash is the server's own, of the bytes it got: never the browser's word (audit SEC-10)
      return { name, kind, mediaType: type, data: o.data, sha256: sha256Hex(Buffer.from(o.data, "base64")), size: Number(o.size) || 0 };
    });
  } catch (e) {
    return fail(400, e instanceof Error && e.message.includes(":") ? `${e.message}.` : "The files could not be read: send photos, Excel files or PDFs.");
  }

  // every Excel file is opened before the AI is asked anything: one that opens to far more than a report is refused
  // whole (lib/server/workbook.ts); one that is no workbook fails on its own, as before
  let texts: (string | Error | null)[];
  try {
    texts = await Promise.all(files.map((f) => f.kind !== "sheet" ? null : sheetText(f.name, Buffer.from(f.data, "base64")).catch((e: unknown) => {
      if (e instanceof WorkbookRefused) throw new WorkbookRefused(`${f.name}: ${e.message}`);
      return e instanceof Error ? e : new Error(String(e));
    })));
  } catch (e) {
    return fail(400, e instanceof Error ? e.message : String(e));
  }

  const apiKey = apiKeyOf();
  if (!apiKey) return fail(503, "There is no Claude API key: set ANTHROPIC_API_KEY and restart the app.");
  const [status, inp, prior] = await Promise.all([aiStatusFor(user), trackingInputs(), priorImports("report", files.map((f) => f.sha256))]);
  if (!status.ok) return fail(403, AI_DENY_TEXT[status.reason!]);
  if (!inp) return fail(409, "The report has no inputs yet.");
  // every paper is kept as it was read (H4): its recording links to it once confirmed; a paper not kept is still read
  // (written while the AI reads them, awaited before the answer)
  const keeping = Promise.all(files.map(async (f) => {
    const ext = paperExt(f.kind, f.name);
    return ext ? storePaper(f.sha256, ext, Buffer.from(f.data, "base64")).catch((e) => { console.error(`paper not kept (${f.name})`, e); return null; }) : null;
  }));

  const vocab = intakeVocab(inp);
  const system = intakePrompt(vocab, { dayISO, shift, examples: logExamples(inp), machines: machineExamples(inp) });
  const format = intakeFormat(vocab);
  const usage = await prisma.aiUsage.create({ data: { userId: user.id, model: MODEL, question: `📄 Production report: paper read (${files.length} file${files.length === 1 ? "" : "s"})` } });
  const startedAt = Date.now();
  const client = new Anthropic({ apiKey, maxRetries: 2, timeout: (maxDuration - 20) * 1000 });

  const reads = await Promise.allSettled(files.map(async (f, i) => {
    const text = texts[i];
    if (text instanceof Error) throw text;
    const doc =
      f.kind === "image" ? { type: "image" as const, source: { type: "base64" as const, media_type: f.mediaType as PhotoMediaType, data: f.data } }
      : f.kind === "pdf" ? { type: "document" as const, source: { type: "base64" as const, media_type: "application/pdf" as const, data: f.data } }
      : { type: "text" as const, text: text ?? "" };
    return client.beta.messages.stream({
      model: MODEL,
      max_tokens: 32_000,
      system,
      output_config: { effort: "high", format },
      // a refused read goes to the model the server picks for that kind of refusal, not a dead end
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      messages: [{ role: "user", content: [doc, { type: "text" as const, text: `Read the production and the attendance on this ${f.kind === "sheet" ? "Excel file" : f.kind === "pdf" ? "PDF" : "paper"} ("${f.name}").` }] }],
    }).finalMessage();
  }));

  let tokens: AiTokens = NO_TOKENS;
  let cost = 0;
  const log: LogDraft[] = [], att: AttDraft[] = [];
  const results = reads.map((r, i) => {
    const f = files[i];
    if (r.status === "rejected") {
      const e = r.reason;
      console.error(`AI paper read failed (${f.name})`, e);
      return { name: f.name, kind: f.kind, rows: 0, note: "", error: photoReadFailure(e instanceof Anthropic.APIError ? e.status : undefined, e instanceof Error ? e.message : String(e)) };
    }
    const res = r.value;
    const t = usageTokens(res.usage);
    tokens = addTokens(tokens, t);
    cost += costUsd(res.model || MODEL, t);
    const read = photoReadOutput(res as unknown as Parameters<typeof photoReadOutput>[0]) as { production?: unknown; attendance?: unknown; note?: unknown } | null;
    const got = read ? cleanRead(read, vocab, i, { dayISO, shift }) : { log: [], att: [] };
    log.push(...got.log);
    att.push(...got.att);
    return {
      name: f.name,
      kind: f.kind,
      rows: got.log.length + got.att.length,
      note: read && typeof read.note === "string" ? read.note.slice(0, 600)
        : res.stop_reason === "refusal" ? "The AI declined to read this file."
        : res.stop_reason === "max_tokens" ? "The file was too long to read at once: the last lines may be missing."
        : "The AI's read could not be used: try again.",
      error: null as string | null,
    };
  });
  const failed = results.filter((x) => x.error).length;
  await prisma.aiUsage.update({
    where: { id: usage.id },
    data: { calls: reads.length, ...tokens, costUsd: Math.round(cost * 1e6) / 1e6, totalMs: Date.now() - startedAt, finishedAt: new Date(), ...(failed ? { error: `${failed} of ${reads.length} files not read` } : {}) },
  }).catch(() => {});
  if (failed === results.length) return fail(502, results[0].error!);

  const sorted = sortRead(log, att, vocab);
  const dup = alreadyIn(inp, sorted.log.map((r) => logCells(r, "")), sorted.att.map((r) => attCells(r, "")));
  const kept = await keeping;
  return Response.json({
    dupLog: dup.log, dupAtt: dup.att,
    files: results.map((x, i) => ({ ...x, sha256: files[i].sha256, seal: fileSeal(files[i].sha256, user.id), size: files[i].size, prior: prior.get(files[i].sha256) ?? [], kept: kept[i] !== null })),
    log: sorted.log, att: sorted.att, vocab, todayISO: factoryDayISO(new Date()), costUsd: cost,
  });
}
