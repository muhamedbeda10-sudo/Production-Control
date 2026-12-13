import { prisma } from "@/lib/db";
import { fileSeal, priorImports, sha256Hex } from "@/lib/server/importFiles";
import { recordedPapers, trackingInputs } from "@/lib/server/tracking";
import { paperExt, storePaper } from "@/lib/server/uploads";
import { factoryDayISO } from "@/lib/domain/dates";
import { isPhotoMediaType } from "@/lib/domain/photoOutput";
import { WorkbookTooBig, readWorkbook } from "@/lib/server/workbook";
import { intakeVocabInForce } from "@/lib/server/intakeVocab";
import { deniedResponse, requireCan } from "@/lib/server/access";

// Record papers (the Plan Tracker's bar): the papers uploaded (photos, Excel files, PDFs) are kept (uploads/papers,
// H4) and opened beside an empty review; the person types the production and attendance rows off them and records
// them with Confirm (app/report/intakeActions.ts). No AI reads them (Beda 13-12, #591): Claude records a paper through
// the app's API instead. This route only keeps the files and answers what the review needs: each file's seal, its
// recordings before (the same bytes), and the lists the rows are typed from.

export const dynamic = "force-dynamic";

const MAX_BODY = 40_000_000;
const MAX_FILES = 20; // every paper of a day at once
type Kind = "image" | "pdf" | "sheet";

const fail = (status: number, error: string) => Response.json({ error }, { status });

function kindOf(name: string, type: string): Kind | null {
  if (isPhotoMediaType(type)) return "image";
  if (type === "application/pdf" || /\.pdf$/i.test(name)) return "pdf";
  if (/\.(xlsx|xlsm|xls|csv)$/i.test(name)) return "sheet";
  return null;
}

type FileIn = { name: string; kind: Kind; bytes: Buffer; sha256: string; size: number };

export async function POST(request: Request) {
  const gate = await requireCan("papers.record");
  if (!gate.ok) return deniedResponse(gate);
  const user = gate.user;
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return fail(413, "The files are too large: send fewer at once.");

  let files: FileIn[];
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY) return fail(413, "The files are too large: send fewer at once.");
    const body = JSON.parse(raw) as { files?: unknown };
    if (!Array.isArray(body.files) || body.files.length === 0) return fail(400, "Pick a file.");
    if (body.files.length > MAX_FILES) return fail(400, `At most ${MAX_FILES} files at once.`);
    files = body.files.map((x) => {
      const o = (x ?? {}) as { name?: unknown; type?: unknown; data?: unknown; size?: unknown };
      const name = String(o.name ?? "file").slice(0, 200), type = String(o.type ?? "");
      const kind = kindOf(name, type);
      if (!kind || typeof o.data !== "string" || !o.data || !/^[A-Za-z0-9+/=]+$/.test(o.data)) throw new Error(`${name}: not a photo, Excel file or PDF`);
      // the file's hash is the server's own, of the bytes it got: never the browser's word (audit SEC-10)
      const bytes = Buffer.from(o.data, "base64");
      return { name, kind, bytes, sha256: sha256Hex(bytes), size: Number(o.size) || 0 };
    });
  } catch (e) {
    return fail(400, e instanceof Error && e.message.includes(":") ? `${e.message}.` : "The files could not be opened: send photos, Excel files or PDFs.");
  }

  // an Excel file is opened before it is kept: one that opens to far more than a report refuses the request, one that
  // is no workbook (an old .xls included) is kept with its error said beside it (lib/server/workbook.ts)
  let errors: (string | null)[];
  try {
    errors = await Promise.all(files.map((f) => (f.kind !== "sheet" || /\.csv$/i.test(f.name) ? null : readWorkbook(f.bytes).then(() => null, (e: unknown) => {
      if (e instanceof WorkbookTooBig) throw new Error(`${f.name}: ${e.message}`);
      return "This Excel file could not be opened: send it again, or as a photo or PDF.";
    }))));
  } catch (e) {
    return fail(400, e instanceof Error ? e.message : String(e));
  }

  const hashes = files.map((f) => f.sha256);
  const [inp, prior, recorded] = await Promise.all([trackingInputs(), priorImports("report", hashes), recordedPapers(prisma, hashes)]);
  if (!inp) return fail(409, "The report has no inputs yet.");
  const [vocab, kept] = await Promise.all([
    intakeVocabInForce(inp),
    // every paper is kept as it came (H4): its recording links to it once confirmed
    Promise.all(files.map(async (f) => {
      const ext = paperExt(f.kind, f.name);
      return ext ? storePaper(f.sha256, ext, f.bytes).catch((e) => { console.error(`paper not kept (${f.name})`, e); return null; }) : null;
    })),
  ]);
  return Response.json({
    flags: { log: [], att: [] },
    // "recorded before" only while that recording still counts (a recording voided on the Log may be typed again)
    files: files.map((f, i) => ({
      name: f.name, kind: f.kind, error: errors[i], sha256: f.sha256, seal: fileSeal(f.sha256, user.id), size: f.size,
      prior: recorded.has(f.sha256) ? prior.get(f.sha256) ?? [] : [], kept: kept[i] !== null,
    })),
    log: [], att: [], vocab, todayISO: factoryDayISO(new Date()),
  });
}
