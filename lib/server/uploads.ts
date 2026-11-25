import "server-only";
import path from "node:path";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { getCurrentUser } from "@/lib/server/auth";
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

export type UploadFolder = "notes" | "avatars";
export const UPLOAD_FOLDERS: readonly UploadFolder[] = ["notes", "avatars"];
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

// ---- who may open a file: anyone signed in — a worklist note's photos and
// people's round buttons are for everyone signed in, as the screens that show them are ----

const SAFE_NAME = /^[\w][\w.-]*$/;
const notFound = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

// images and PDFs open in the browser; everything else downloads
const INLINE = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".pdf"]);

/** The headers a stored file goes back with: its type by its extension, and
 *  nothing in it allowed to run, frame or be guessed into a web page. Cached
 *  by the person's own browser only — never by a shared cache, which would
 *  hand it to someone not signed in. */
function fileHeaders(name: string): Record<string, string> {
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
  if (!SAFE_NAME.test(name) || !UPLOAD_TYPES[uploadExt(name)]) return notFound();
  const user = await getCurrentUser();
  if (!user) return notFound();
  try {
    const buf = await readFile(path.join(/*turbopackIgnore: true*/ process.cwd(), "uploads", folder, name));
    return new Response(new Uint8Array(buf), { headers: fileHeaders(name) });
  } catch {
    return notFound();
  }
}
