import Anthropic from "@anthropic-ai/sdk";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/server/auth";
import { AI_IMPORTS_OFF, aiImportsOn } from "@/lib/server/aiImports";
import { aiStatusFor, apiKeyOf } from "@/lib/server/ai/access";
import { READ_BUSY_TEXT, reserveRead } from "@/lib/server/ai/chatReservation";
import { meterStream, requestChars, requestCostUsd, stoppedOnOurSide } from "@/lib/server/ai/meter";
import { fileSeal, priorImports, sha256Hex } from "@/lib/server/importFiles";
import { recordedPapers, reviewPaperFlags, trackingInputs } from "@/lib/server/tracking";
import { paperExt, storePaper } from "@/lib/server/uploads";
import { WorkbookRefused, WorkbookTooBig, readWorkbook, textGridOf } from "@/lib/server/workbook";
import { AI_DENY_TEXT, NO_TOKENS, addTokens, callUsage, type AiTokens } from "@/lib/domain/ai";
import { READ_MAX_PDF_PAGES, READ_MAX_TOTAL_PAGES, READ_PARALLEL, mapPool, pdfPages } from "@/lib/domain/aiReads";
import { factoryDayISO, pastDayOr } from "@/lib/domain/dates";
import { PHOTO_READ_MODEL as MODEL, isPhotoMediaType, photoReadFailure, photoReadOutput, type PhotoMediaType } from "@/lib/domain/photoOutput";
import { intakeVocabInForce } from "@/lib/server/intakeVocab";
import { SHIFT_NAMES, attCells, cleanRead, factoryNow, intakeExamples, intakeFormat, logCells, intakePrompt, logExamples, machineExamples, sortRead, type AttDraft, type LogDraft, type ShiftName } from "@/lib/tracking/intake";
import { mayRecordPapers } from "@/lib/server/paperRights";

// The production report's AI intake (Beda 09-12): the papers uploaded (photos, Excel files, PDFs) are read by the AI
// into production (Log) and attendance rows, in the sheet's own columns and lists. This route only READS: the person
// checks every row in the review and records them with Confirm (app/report/intakeActions.ts). Each file is read on its
// own, READ_PARALLEL at a time; one failing leaves the others standing. One read at a time per person, its expected
// cost reserved against the caps before the first call (reserveRead), and what it really cost — a file whose read
// broke off half-way included — counted on the person when it ends (AiUsage).

export const dynamic = "force-dynamic";
// twenty files, four at a time, each call up to READ_CALL_MS
export const maxDuration = 800;

const MAX_BODY = 40_000_000;
const MAX_FILES = 20; // every paper of a day at once (Beda 09-12: drop them all, the app sorts them)
const MAX_TEXT = 300_000; // an Excel file's CSV, at most
const MAX_TOKENS = 32_000;
/** One file's call, at most; and no file starts after the read has run this long, so it ends inside maxDuration. */
const READ_CALL_MS = 280_000;
const LAST_START_MS = (maxDuration - 20) * 1000 - READ_CALL_MS;
/** The output a file's read is expected to write, for the cost reserved before it starts. */
const RESERVE_OUT_TOKENS = 8_000;
type Kind = "image" | "pdf" | "sheet";

const fail = (status: number, error: string) => Response.json({ error }, { status });

function kindOf(name: string, type: string): Kind | null {
  if (isPhotoMediaType(type)) return "image";
  if (type === "application/pdf" || /\.pdf$/i.test(name)) return "pdf";
  if (/\.(xlsx|xlsm|xls|csv)$/i.test(name)) return "sheet";
  return null;
}

/** A cell as CSV text: quoted when it holds a comma, a quote or a line break. */
const csvCell = (t: string) => (/[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t);

/** A CSV file's text: UTF-8, else the Arabic Windows code page Excel saves "CSV" in on an Arabic PC; blank lines left out. */
function csvText(bytes: Buffer): string {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^\uFEFF/, "");
  } catch {
    text = new TextDecoder("windows-1256").decode(bytes);
  }
  return text.split(/\r?\n/).filter((l) => /[^,;\s]/.test(l)).join("\n");
}

/** An Excel / CSV file as text the AI reads: every sheet as CSV (blank rows left out), under its name; at most
 *  MAX_TEXT, the sheets past it not turned into text at all. */
async function sheetText(name: string, bytes: Buffer): Promise<string> {
  let text = `File "${name}"\n\n`;
  if (/\.csv$/i.test(name)) {
    text += csvText(bytes);
  } else {
    const wb = await readWorkbook(bytes);
    for (const s of wb.names) {
      if (text.length > MAX_TEXT) break;
      const csv = textGridOf(wb, s).filter((r) => r.some(Boolean)).map((r) => r.map(csvCell).join(",")).join("\n");
      if (csv) text += `### Sheet "${s}"\n${csv}\n\n`;
    }
    text = text.trimEnd();
  }
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}\n[... cut: the file is longer]` : text;
}

type FileIn = { name: string; kind: Kind; mediaType: string; data: string; bytes: Buffer; sha256: string; size: number };
type Read = { ok: true; res: Anthropic.Beta.Messages.BetaMessage } | { ok: false; error: string };

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return fail(401, "You are not logged in: refresh the page.");
  if (!mayRecordPapers(user)) return fail(403, "Recording papers on the production report is not among your rights.");
  if (!(await aiImportsOn(user))) return fail(403, AI_IMPORTS_OFF);
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return fail(413, "The files are too large: send fewer at once.");

  let files: FileIn[];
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
      const bytes = Buffer.from(o.data, "base64"); // decoded once: the hash, the PDF's pages, the workbook, the paper kept
      return { name, kind, mediaType: type, data: o.data, bytes, sha256: sha256Hex(bytes), size: Number(o.size) || 0 };
    });
  } catch (e) {
    return fail(400, e instanceof Error && e.message.includes(":") ? `${e.message}.` : "The files could not be read: send photos, Excel files or PDFs.");
  }
  // a PDF's pages are what it costs: a bound on each, and on the read
  let pages = 0;
  for (const f of files.filter((x) => x.kind === "pdf")) {
    const n = pdfPages(f.bytes) ?? 0;
    if (n > READ_MAX_PDF_PAGES) return fail(400, `${f.name} has ${n} pages: at most ${READ_MAX_PDF_PAGES} pages a PDF. Split it.`);
    pages += n;
  }
  if (pages > READ_MAX_TOTAL_PAGES) return fail(400, `These PDFs have ${pages} pages: at most ${READ_MAX_TOTAL_PAGES} pages in one read. Send fewer at once.`);

  // every Excel file is opened before the AI is asked anything: one that opens to far more than a report is refused
  // whole (lib/server/workbook.ts); one that is no workbook (an old .xls included) fails on its own
  let texts: (string | Error | null)[];
  try {
    texts = await Promise.all(files.map((f) => f.kind !== "sheet" ? null : sheetText(f.name, f.bytes).catch((e: unknown) => {
      if (e instanceof WorkbookTooBig) throw new WorkbookRefused(`${f.name}: ${e.message}`);
      return e instanceof Error ? e : new Error(String(e));
    })));
  } catch (e) {
    return fail(400, e instanceof Error ? e.message : String(e));
  }

  const apiKey = apiKeyOf();
  if (!apiKey) return fail(503, "There is no Claude API key: set ANTHROPIC_API_KEY and restart the app.");
  const hashes = files.map((f) => f.sha256);
  const [status, inp, prior, recorded] = await Promise.all([aiStatusFor(user), trackingInputs(), priorImports("report", hashes), recordedPapers(prisma, hashes)]);
  if (!status.ok) return fail(403, AI_DENY_TEXT[status.reason!]);
  if (!inp) return fail(409, "The report has no inputs yet.");

  const vocab = await intakeVocabInForce(inp);
  const system = intakePrompt(vocab, { dayISO, shift });
  // the earlier rows are data beside each file, never the system prompt's (AI-4)
  const examples = intakeExamples({ examples: logExamples(inp), machines: machineExamples(inp) });
  const format = intakeFormat(vocab);
  // each file's request, ready before anything is spent (an Excel file that cannot be opened fails here, alone)
  const requests = files.map((f, i) => {
    try {
      const text = texts[i];
      if (text instanceof Error) throw text;
      const doc =
        f.kind === "image" ? { type: "image" as const, source: { type: "base64" as const, media_type: f.mediaType as PhotoMediaType, data: f.data } }
        : f.kind === "pdf" ? { type: "document" as const, source: { type: "base64" as const, media_type: "application/pdf" as const, data: f.data } }
        : { type: "text" as const, text: text ?? "" };
      return {
        model: MODEL,
        max_tokens: MAX_TOKENS,
        system,
        output_config: { effort: "high" as const, format },
        // a refused read goes to the model the server picks for that kind of refusal, not a dead end
        betas: ["server-side-fallback-2026-07-01" as const],
        fallbacks: "default" as const,
        messages: [{ role: "user" as const, content: [{ type: "text" as const, text: examples }, doc, { type: "text" as const, text: `Read the production and the attendance on this ${f.kind === "sheet" ? "Excel file" : f.kind === "pdf" ? "PDF" : "paper"} ("${f.name}").` }] }],
      };
    } catch (e) {
      console.error(`paper could not be opened (${f.name})`, e);
      return null;
    }
  });
  const reserveUsd = requests.reduce((s, p) => s + (p ? requestCostUsd(MODEL, requestChars(p), RESERVE_OUT_TOKENS) : 0), 0);
  const question = `📄 Production report: paper read (${files.length} file${files.length === 1 ? "" : "s"})`;
  const place = await reserveRead({ userId: user.id, model: MODEL, question, reserveUsd, check: () => aiStatusFor(user) });
  if ("busy" in place) return fail(429, READ_BUSY_TEXT);
  if ("deny" in place) return fail(403, AI_DENY_TEXT[place.deny]);
  const usage = place.usage;

  // every paper is kept as it was read (H4): its recording links to it once confirmed; a paper not kept is still read
  // (written while the AI reads them, awaited before the answer)
  const keeping = Promise.all(files.map(async (f) => {
    const ext = paperExt(f.kind, f.name);
    return ext ? storePaper(f.sha256, ext, f.bytes).catch((e) => { console.error(`paper not kept (${f.name})`, e); return null; }) : null;
  }));

  const startedAt = Date.now();
  const client = new Anthropic({ apiKey, maxRetries: 2, timeout: READ_CALL_MS });
  let tokens: AiTokens = NO_TOKENS;
  let cost = 0;
  let calls = 0;
  let finished = false;
  try {
    const reads = await mapPool(files, READ_PARALLEL, async (f, i): Promise<Read> => {
      const params = requests[i];
      if (!params) return { ok: false, error: "The file could not be opened: send it again, or as a photo or PDF." };
      if (Date.now() - startedAt > LAST_START_MS) return { ok: false, error: "Not read: the time for this batch ran out. Send this file again." };
      calls++;
      const stream = client.beta.messages.stream(params);
      const meter = meterStream(stream, { maxTokens: MAX_TOKENS, requestChars: () => requestChars(params) });
      try {
        const res = await stream.finalMessage();
        const used = callUsage(res.usage, res.model, MODEL);
        tokens = addTokens(tokens, used.tokens);
        cost += used.costUsd;
        return { ok: true, res };
      } catch (e) {
        // what a read that broke off had read and written is billed all the same: counted
        const spent = meter.unfinished(MODEL, stoppedOnOurSide(e));
        tokens = addTokens(tokens, spent.tokens);
        cost += spent.costUsd;
        console.error(`AI paper read failed (${f.name})`, e);
        return { ok: false, error: photoReadFailure(e instanceof Anthropic.APIError ? e.status : undefined, e instanceof Error ? e.message : String(e)) };
      }
    });

    const log: LogDraft[] = [], att: AttDraft[] = [];
    const results = reads.map((r, i) => {
      const f = files[i];
      if (!r.ok) return { name: f.name, kind: f.kind, rows: 0, note: "", error: r.error };
      const res = r.res;
      const read = photoReadOutput(res as unknown as Parameters<typeof photoReadOutput>[0]) as { production?: unknown; attendance?: unknown; note?: unknown } | null;
      const got = read ? cleanRead(read, vocab, i, { dayISO, shift, now: factoryNow(new Date()) }) : { log: [], att: [] };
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
    cost = Math.round(cost * 1e6) / 1e6;
    const failed = results.filter((x) => x.error).length;
    await prisma.aiUsage.update({
      where: { id: usage.id },
      data: { calls, ...tokens, costUsd: cost, totalMs: Date.now() - startedAt, finishedAt: new Date(), ...(failed ? { error: `${failed} of ${results.length} files not read` } : {}) },
    }).catch(() => {});
    finished = true;
    if (failed === results.length) return fail(502, results[0].error!);

    const sorted = sortRead(log, att, vocab);
    const flags = await reviewPaperFlags({
      log: sorted.log.map((r) => ({ cells: logCells(r, ""), file: r.file, anyway: false })),
      att: sorted.att.map((r) => ({ cells: attCells(r, ""), file: r.file, anyway: false })),
      hashes,
    });
    const kept = await keeping;
    return Response.json({
      flags: flags ?? { log: [], att: [] },
      // "recorded before" only while that recording still counts (a recording voided on the Log may be read again)
      files: results.map((x, i) => ({ ...x, sha256: files[i].sha256, seal: fileSeal(files[i].sha256, user.id), size: files[i].size, prior: recorded.has(files[i].sha256) ? prior.get(files[i].sha256) ?? [] : [], kept: kept[i] !== null })),
      log: sorted.log, att: sorted.att, vocab, todayISO: factoryDayISO(new Date()), costUsd: cost,
    });
  } finally {
    // a read that failed on the way: what it spent so far stands (never under the reserve), and its place is freed
    if (!finished) {
      await prisma.aiUsage.update({
        where: { id: usage.id },
        data: { calls, ...tokens, costUsd: Math.max(cost, reserveUsd), totalMs: Date.now() - startedAt, finishedAt: new Date(), error: "the read did not finish" },
      }).catch(() => {});
    }
  }
}
