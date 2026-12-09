import "server-only";
import { createSign } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { prisma } from "@/lib/db";
import { ENG, type Cell, type TrackInputs, type TrackOutput } from "@/lib/tracking/engine";
import { APP_ROW0 } from "@/lib/tracking/intake";
import { fromRows, toRows, type InputRow, type InputTab } from "@/lib/tracking/inputs";
import { INPUT_RANGES, META_CELLS, a1Of, inputsFromSheet } from "@/lib/tracking/sheetInputs";
import { serialOf, shiftOf } from "@/lib/tracking/views";

// The tracking engine's inputs in the database, and the engine run on them (app cutover from the planning sheet, S1).
// The inputs are taken whole from the sheet (or an inputs file) and replace the sheet's rows before; rows recorded in
// the app (the AI intake, origin "app") are kept beside them.

/** The planning sheet (Google Sheets id). */
export const PLANNING_SHEET = process.env.PLANNING_SHEET_ID ?? "19lcGOLgDNhf7TnLhKJZJ-W0G_84zOhzo7qelKZ1jmTs";
const API = "https://sheets.googleapis.com/v4/spreadsheets";
const CHUNK = 1000;

/** Replaces the inputs in force with these, in one transaction. The rows recorded in the app (origin "app") stay:
 *  they come after the sheet's rows (APP_ROW0), so the sheet's row numbers are its own. */
export async function saveInputs(inp: TrackInputs, source: "sheet" | "file", by: string | null): Promise<{ rows: number; appRows: number }> {
  const { meta, rows } = toRows(inp);
  let appRows = 0;
  await prisma.$transaction(async (tx) => {
    await tx.trackRow.deleteMany({ where: { origin: "sheet" } });
    appRows = await tx.trackRow.count({ where: { origin: "app" } });
    for (let i = 0; i < rows.length; i += CHUNK) {
      await tx.trackRow.createMany({ data: rows.slice(i, i + CHUNK).map((r) => ({ tab: r.tab, rowNo: r.rowNo, cells: r.cells })) });
    }
    const m = { rd: meta.rd === "" ? null : meta.rd, shift: meta.shift, mtrError: meta.mtrError, source, rows: rows.length + appRows, engineVer: ENG.VER, importedAt: new Date(), importedBy: by };
    await tx.trackMeta.upsert({ where: { id: 1 }, create: { id: 1, ...m }, update: m });
  }, { timeout: 120_000 });
  cache = null;
  return { rows: rows.length, appRows };
}

/** Rows recorded in the app (a paper the AI read, checked and confirmed): added after the last row of their tab, in
 *  one transaction, and the report recomputed from them (TrackMeta.importedAt moves, the cache follows it). */
export async function appendAppRows(add: { log: Cell[][]; att: Cell[][] }, by: string | null, fromFile: string): Promise<{ log: number; att: number }> {
  if (!add.log.length && !add.att.length) return { log: 0, att: 0 };
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    // one record at a time: two Confirms at once would both take the same next row numbers
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(7381001)`;
    for (const tab of ["log", "att"] as const) {
      const cells = add[tab];
      if (!cells.length) continue;
      const last = await tx.trackRow.aggregate({ where: { tab, rowNo: { gte: APP_ROW0 } }, _max: { rowNo: true } });
      const from = (last._max.rowNo ?? APP_ROW0 - 1) + 1;
      await tx.trackRow.createMany({ data: cells.map((c, i) => ({ tab, rowNo: from + i, cells: c, origin: "app", recordedBy: by, recordedAt: now, fromFile: fromFile.slice(0, 300) })) });
    }
    await tx.trackMeta.update({ where: { id: 1 }, data: { importedAt: now, rows: { increment: add.log.length + add.att.length } } });
  });
  cache = null;
  return { log: add.log.length, att: add.att.length };
}

/** The inputs in force, or null when none were taken yet. */
export async function loadInputs(): Promise<{ inp: TrackInputs; importedAt: Date } | null> {
  const meta = await prisma.trackMeta.findUnique({ where: { id: 1 } });
  if (!meta) return null;
  const rows = await prisma.trackRow.findMany({ select: { tab: true, rowNo: true, cells: true } });
  const inp = fromRows({ rd: meta.rd ?? "", shift: meta.shift, mtrError: meta.mtrError }, rows as unknown as InputRow[]);
  return { inp, importedAt: meta.importedAt };
}

// The inputs in force and the engine's result for a few report days + shifts (a run takes about half a second), kept
// in memory until the inputs change (TrackMeta.importedAt): reading 20,000 input rows again per screen is the slow part.
let cache: { at: number; inp: TrackInputs; runs: Map<string, TrackOutput> } | null = null;
const KEEP = 12;

/** The planning sheet's last state (Beda 09-12: the app is the source from now on), shipped with the app: a database
 *  with no inputs yet (the server's first start) takes it once, by itself. */
export const SHEET_FINAL = path.join(process.cwd(), "data/tracking/sheet-final-2026-12-09.json.gz");
let seeding: Promise<boolean> | null = null;
function seedFromSheetFinal(): Promise<boolean> {
  seeding ??= (async () => {
    try {
      const inp = JSON.parse(gunzipSync(await readFile(SHEET_FINAL)).toString("utf8")) as TrackInputs;
      if (await prisma.trackMeta.findUnique({ where: { id: 1 }, select: { id: true } })) return true;
      const r = await saveInputs(inp, "file", "the sheet's last state (09-12)");
      console.log(`tracking: took the sheet's last state (${r.rows} rows)`);
      return true;
    } catch (e) {
      console.error("tracking: the sheet's last state could not be taken", e);
      return false;
    } finally {
      seeding = null;
    }
  })();
  return seeding;
}

async function inputsInForce(): Promise<{ inp: TrackInputs; importedAt: Date } | null> {
  let meta = await prisma.trackMeta.findUnique({ where: { id: 1 }, select: { importedAt: true } });
  if (!meta && (await seedFromSheetFinal())) meta = await prisma.trackMeta.findUnique({ where: { id: 1 }, select: { importedAt: true } });
  if (!meta) return null;
  const at = meta.importedAt.getTime();
  if (cache?.at !== at) {
    const got = await loadInputs();
    if (!got) return null;
    cache = { at: got.importedAt.getTime(), inp: got.inp, runs: new Map() };
  }
  return { inp: cache.inp, importedAt: new Date(cache.at) };
}

/** Every view of the report for a day and shift (default: the ones the inputs were taken with). */
export async function trackingReport(opts: { rd?: number; shift?: string } = {}): Promise<{ out: TrackOutput; inp: TrackInputs; importedAt: Date } | null> {
  const got = await inputsInForce();
  if (!got || !cache) return null;
  const inp: TrackInputs = { ...got.inp, ...(opts.rd !== undefined ? { rd: opts.rd } : {}), ...(opts.shift ? { shift: opts.shift } : {}) };
  const key = `${inp.rd}|${inp.shift}`;
  let out = cache.runs.get(key);
  if (!out) {
    out = ENG.computeAll(inp);
    cache.runs.set(key, out);
    if (cache.runs.size > KEEP) cache.runs.delete(cache.runs.keys().next().value as string);
  }
  return { out, inp, importedAt: got.importedAt };
}

/** The recorded days (serials, newest first) and the report day the inputs were taken with. */
export async function trackingDays(): Promise<{ days: number[]; rd: number | null; importedAt: Date } | null> {
  const got = await inputsInForce();
  if (!got) return null;
  return { days: ENG.logDays(got.inp), rd: typeof got.inp.rd === "number" ? got.inp.rd : null, importedAt: got.importedAt };
}

// ---------- reading the planning sheet (a Google service account, key in GOOGLE_SA_KEY) ----------

interface SaKey { client_email: string; private_key: string }
function saKey(): SaKey {
  const raw = process.env.GOOGLE_SA_KEY;
  if (!raw) throw new Error("GOOGLE_SA_KEY is not set: the app cannot read the planning sheet.");
  const text = raw.trim().startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
  const k = JSON.parse(text) as SaKey;
  if (!k.client_email || !k.private_key) throw new Error("GOOGLE_SA_KEY is not a service-account key.");
  return k;
}

async function accessToken(): Promise<string> {
  const k = saKey();
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const head = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({ iss: k.client_email, scope: "https://www.googleapis.com/auth/spreadsheets.readonly", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 })}`;
  const sig = createSign("RSA-SHA256").update(head).sign(k.private_key, "base64url");
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${head}.${sig}` }),
  });
  if (!r.ok) throw new Error(`Google sign-in failed (${r.status}).`);
  return ((await r.json()) as { access_token: string }).access_token;
}

async function get<T>(url: string, token: string): Promise<T> {
  const r = await fetch(url, { headers: { authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(`Reading the planning sheet failed (${r.status}): is it shared with the service account?`);
  return (await r.json()) as T;
}

type ValueRanges = { valueRanges: { values?: unknown[][] }[] };
const batch = (token: string, ranges: string[], render: "UNFORMATTED_VALUE" | "FORMATTED_VALUE") =>
  get<ValueRanges>(`${API}/${PLANNING_SHEET}/values:batchGet?${new URLSearchParams([...ranges.map((r) => ["ranges", r]), ["valueRenderOption", render], ["dateTimeRenderOption", "SERIAL_NUMBER"]])}`, token)
    .then((d) => d.valueRanges.map((v) => v.values ?? []));

/** The engine's inputs read from the planning sheet now (Code.gs readInputs_). */
export async function readSheetInputs(): Promise<TrackInputs> {
  const token = await accessToken();
  const info = await get<{ sheets: { properties: { title: string } }[] }>(`${API}/${PLANNING_SHEET}?fields=sheets.properties.title`, token);
  const have = new Set(info.sheets.map((s) => s.properties.title));
  const ranges = INPUT_RANGES.filter((r) => have.has(r.tab));
  const a1 = ranges.map(a1Of);
  const [raw, shown, meta, metaShown] = await Promise.all([
    batch(token, a1, "UNFORMATTED_VALUE"),
    batch(token, a1, "FORMATTED_VALUE"),
    batch(token, [META_CELLS.rd, META_CELLS.mtrA1], "UNFORMATTED_VALUE"),
    batch(token, [META_CELLS.shift], "FORMATTED_VALUE"),
  ]);
  const tabs = Object.fromEntries(ranges.map((r, i) => [r.key, { raw: raw[i], shown: shown[i] }]));
  return inputsFromSheet(tabs, { rd: meta[0]?.[0]?.[0], shift: metaShown[0]?.[0]?.[0], mtrA1: meta[1]?.[0]?.[0] });
}

/** How many rows each input holds now (for the sync's report). */
export async function inputCounts(): Promise<Partial<Record<InputTab, number>>> {
  const g = await prisma.trackRow.groupBy({ by: ["tab"], _count: { _all: true } });
  return Object.fromEntries(g.map((x) => [x.tab, x._count._all]));
}

/** The report a screen asks for by its address: ?day= (ISO; a recorded day, else the one the inputs were taken with,
 *  else the newest recorded) and ?shift= (full | day | night). Null when no inputs were taken yet. */
export async function reportFor(day?: string | null, shift?: string | null) {
  const d = await trackingDays();
  if (!d) return null;
  const asked = day ? serialOf(day) : null;
  const rd = asked !== null && d.days.includes(asked) ? asked : d.rd ?? d.days[0] ?? null;
  const sh = shiftOf(shift);
  const rep = await trackingReport({ ...(rd !== null ? { rd } : {}), shift: sh.engine });
  if (!rep) return null;
  return { out: rep.out, inp: rep.inp, rd, shift: sh, days: d.days, importedAt: d.importedAt };
}
