import "server-only";
import path from "node:path";
import { access, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import type { User } from "@prisma/client";
import { getCurrentUser } from "@/lib/server/auth";
import { mayOpenPapers } from "@/lib/server/paperRights";
import { userCan } from "@/lib/server/access";
import { contentDisposition } from "@/lib/domain/download";
import { UPLOAD_TYPES, uploadExt } from "@/lib/domain/uploadFiles";

// The files people attach — today a person's own photo on their round button;
// a worklist note's photos from before are still served — opened only by
// someone signed in.
//
// Where they are kept: on the server's disk (the app's own uploads/ folder, a
// persistent volume in production — DEPLOY.md), served by
// app/uploads/<folder>/[name] with the checks below.
//
// The app once kept them in a Vercel Blob store; that store is no longer used.
// An address left from then (/files/… or https://…) is not served or deleted
// here — the account simply moves on when it is replaced or removed.

export type UploadFolder = "notes" | "avatars" | "papers" | "reports";
export const UPLOAD_FOLDERS: readonly UploadFolder[] = ["notes", "avatars", "papers", "reports"];
export const isUploadFolder = (v: string): v is UploadFolder => (UPLOAD_FOLDERS as readonly string[]).includes(v);

/** Store one checked file; its address. */
async function storeOne(folder: UploadFolder, ext: string, bytes: Buffer): Promise<string> {
  const dir = path.join(/*turbopackIgnore: true*/ process.cwd(), "uploads", folder);
  await mkdir(dir, { recursive: true });
  const name = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`;
  await writeFile(path.join(dir, name), bytes);
  return `/uploads/${folder}/${name}`;
}

/** Store bytes already checked by the caller (an avatar, shrunk and typed). */
export async function storeChecked(folder: UploadFolder, ext: string, bytes: Buffer): Promise<string> {
  return storeOne(folder, ext, bytes);
}

// ---- the production papers (H4): every paper recorded (through the API) is kept under its content's hash, so the same
// paper read twice is one file, and its recording (TrackRecording.files) links to it ----

const SHEET_EXTS = [".xlsx", ".xls", ".csv"];
const PAPER_EXTS = [".jpg", ".png", ".webp", ".gif", ".pdf", ...SHEET_EXTS] as const;
const papersDir = () => path.join(/*turbopackIgnore: true*/ process.cwd(), "uploads", "papers");

/** Keeps one read paper (its bytes as read); its address. A paper kept already is not written again. */
export async function storePaper(sha256: string, ext: string, bytes: Buffer): Promise<string> {
  const dir = papersDir(), name = `${sha256}${ext}`;
  await mkdir(dir, { recursive: true });
  try { await access(path.join(dir, name)); } catch { await writeFile(path.join(dir, name), bytes); }
  return `/uploads/papers/${name}`;
}

/** Where a paper read earlier is kept (null: it was not kept). */
export async function paperUrl(sha256: string): Promise<string | null> {
  if (!/^[a-f0-9]{64}$/.test(sha256)) return null;
  for (const ext of PAPER_EXTS) {
    try { await access(path.join(papersDir(), `${sha256}${ext}`)); return `/uploads/papers/${sha256}${ext}`; } catch { /* not this one */ }
  }
  return null;
}

/** Delete a stored file. One already gone is fine — the row has moved on. */
export async function dropStored(url: string | null | undefined): Promise<void> {
  if (!url) return;
  try {
    // only the app's own folder — an old Blob address has nothing here to delete
    if (url.startsWith("/uploads/")) {
      const [, , folder, name] = url.split("/");
      if (isUploadFolder(folder) && SAFE_NAME.test(name ?? "")) await rm(path.join(/*turbopackIgnore: true*/ process.cwd(), "uploads", folder, name));
    }
  } catch {
    /* already gone */
  }
}

// ---- a report's Excel file made for its preview (#953): kept under its content's hash, so the download after the preview
// is the very file looked at; a day later it goes, when another is made (the app has no clock, ADR 0113) ----

const REPORT_KEEP_MS = 24 * 3_600_000;

/** Keeps a report's file for its preview and drops the ones older than a day; its kept name. */
export async function storeReportFile(sha256: string, bytes: Uint8Array, now = Date.now()): Promise<string> {
  const dir = path.join(/*turbopackIgnore: true*/ process.cwd(), "uploads", "reports"), name = `${sha256}.xlsx`;
  await mkdir(dir, { recursive: true });
  for (const f of await readdir(dir).catch(() => [] as string[])) {
    if (f === name) continue;
    const at = await stat(path.join(dir, f)).then((x) => x.mtimeMs, () => now);
    if (now - at > REPORT_KEEP_MS) await rm(path.join(dir, f), { force: true });
  }
  await writeFile(path.join(dir, name), bytes);
  return name;
}

// ---- who may open a file, folder by folder: a worklist note's photos and people's round buttons are for everyone
// signed in, as the screens that show them are; the production papers for whom sees the Log or records them (PERM-2) ----

const MAY_OPEN: Record<UploadFolder, (user: User) => boolean> = { notes: () => true, avatars: () => true, papers: mayOpenPapers, reports: (u) => userCan(u, "report.read") };

const SAFE_NAME = /^[\w][\w.-]*$/;
const notFound = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

// images and PDFs open in the browser; everything else downloads
const INLINE = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".pdf"]);

/** The headers a stored file goes back with: its type by its extension, and
 *  nothing in it allowed to run, frame or be guessed into a web page. Cached
 *  by the person's own browser only — never by a shared cache, which would
 *  hand it to someone not signed in. */
export function fileHeaders(name: string): Record<string, string> {
  const ext = uploadExt(name);
  const inline = INLINE.has(ext);
  return {
    "Content-Type": UPLOAD_TYPES[ext] ?? "application/octet-stream",
    "Content-Disposition": contentDisposition(name, inline),
    "Cache-Control": "private, max-age=86400, immutable",
    "X-Content-Type-Options": "nosniff",
    "Cross-Origin-Resource-Policy": "same-origin",
    // a PDF opens in the browser's own viewer, which a sandboxed page cannot
    // load — its bytes were checked to be a PDF when it was stored
    ...(ext === ".pdf" ? {} : { "Content-Security-Policy": inline ? "default-src 'none'; style-src 'unsafe-inline'; sandbox" : "default-src 'none'; sandbox" }),
  };
}

/** A file kept in the app's own folder — they cannot live in
 *  public/: production serves only the public files that existed at build. */
export async function serveUpload(folder: UploadFolder, name: string): Promise<Response> {
  const buf = await readUpload(folder, name);
  return buf ? new Response(new Uint8Array(buf), { headers: fileHeaders(name) }) : notFound();
}

/** A kept file's bytes for the person signed in, or null: a name not ours, a type not kept, someone who may not open
 *  the folder (MAY_OPEN), or a file gone. The one check before any kept file is served or read (a sheet's preview). */
export async function readUpload(folder: UploadFolder, name: string): Promise<Buffer | null> {
  if (!SAFE_NAME.test(name) || !UPLOAD_TYPES[uploadExt(name)]) return null;
  const user = await getCurrentUser();
  if (!user || !MAY_OPEN[folder](user)) return null;
  try {
    return await readFile(path.join(/*turbopackIgnore: true*/ process.cwd(), "uploads", folder, name));
  } catch {
    return null;
  }
}
