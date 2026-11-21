import "server-only";
import path from "node:path";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { BlobError, BlobNotFoundError, BlobRequestAbortedError, BlobServiceNotAvailable, BlobServiceRateLimited, del, get, put } from "@vercel/blob";
import { getCurrentUser } from "@/lib/server/auth";
import { contentDisposition } from "@/lib/domain/download";
import { UPLOAD_TYPES, uploadExt } from "@/lib/domain/uploadFiles";

// The files people attach — today a person's own photo on their round button;
// a worklist note's photos from before are still served — opened only by
// someone signed in.
//
// Where they are kept:
//  - on the server's disk (the app's own uploads/ folder, a persistent volume
//    in production), served by app/uploads/<folder>/[name] with the checks;
//  - in a Vercel Blob store when BLOB_READ_WRITE_TOKEN is set. A PRIVATE store
//    keeps them behind the app: the address stored is the app's own
//    /files/<path>, which checks the session before it reads the blob with the
//    store's token. A store made public takes public blobs only — those still
//    work, at an unguessable address.

export type UploadFolder = "notes" | "avatars";
export const UPLOAD_FOLDERS: readonly UploadFolder[] = ["notes", "avatars"];
export const isUploadFolder = (v: string): v is UploadFolder => (UPLOAD_FOLDERS as readonly string[]).includes(v);

/** The app's own address of a file in a private Blob store. */
export const PRIVATE_PREFIX = "/files/";

// ---- Blob: private first, public only where the store takes nothing else ----

/** Set once this server learns its store is a public one. */
let publicStore = false;
/** Tests only: forget what the store was learned to be. */
export function forgetStoreKind(): void {
  publicStore = false;
}

/** Whether a failed private write is the store refusing private blobs — not
 *  the service being busy or down, which should fail the upload instead. */
function storeRefusedPrivate(e: unknown): boolean {
  return e instanceof BlobError && !(e instanceof BlobServiceNotAvailable || e instanceof BlobServiceRateLimited || e instanceof BlobRequestAbortedError);
}

async function putBlob(folder: UploadFolder, ext: string, bytes: Buffer, type: string): Promise<string> {
  const pathname = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`;
  if (!publicStore) {
    try {
      const blob = await put(pathname, bytes, { access: "private", contentType: type, addRandomSuffix: true });
      return `${PRIVATE_PREFIX}${blob.pathname}`;
    } catch (e) {
      if (!storeRefusedPrivate(e)) throw e;
      publicStore = true;
      console.warn("uploads: the Blob store refused a private file — it is a public store; files are stored public until it is replaced by a private one (DEPLOY.md).", e instanceof Error ? e.message : e);
    }
  }
  const blob = await put(pathname, bytes, { access: "public", contentType: type, addRandomSuffix: true });
  return blob.url;
}

/** Store one checked file; its address. */
async function storeOne(folder: UploadFolder, ext: string, bytes: Buffer, type: string): Promise<string> {
  if (process.env.BLOB_READ_WRITE_TOKEN) return putBlob(folder, ext, bytes, type);
  const dir = path.join(/*turbopackIgnore: true*/ process.cwd(), "uploads", folder);
  await mkdir(dir, { recursive: true });
  const name = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`;
  await writeFile(path.join(dir, name), bytes);
  return `/uploads/${folder}/${name}`;
}

/** Store bytes already checked by the caller (an avatar, shrunk and typed). */
export async function storeChecked(folder: UploadFolder, ext: string, bytes: Buffer, type: string): Promise<string> {
  return storeOne(folder, ext, bytes, type);
}

/** Delete a stored file. One already gone is fine — the row has moved on. */
export async function dropStored(url: string | null | undefined): Promise<void> {
  if (!url) return;
  try {
    if (url.startsWith(PRIVATE_PREFIX)) await del(url.slice(PRIVATE_PREFIX.length));
    else if (url.startsWith("https://")) await del(url);
    else if (url.startsWith("/uploads/")) {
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

/** A file kept in the app's own folder (no Blob store) — they cannot live in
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

/** A file in the private Blob store, read with the store's token for
 *  someone who may open it. */
export async function servePrivateBlob(parts: readonly string[]): Promise<Response> {
  const [folder, name, ...rest] = parts;
  if (rest.length > 0 || !folder || !name || !isUploadFolder(folder) || !SAFE_NAME.test(name) || !UPLOAD_TYPES[uploadExt(name)]) return notFound();
  const user = await getCurrentUser();
  const pathname = `${folder}/${name}`;
  if (!user) return notFound();
  if (!process.env.BLOB_READ_WRITE_TOKEN) return notFound();
  try {
    const r = await get(pathname, { access: "private" });
    if (!r || r.statusCode !== 200) return notFound();
    return new Response(r.stream, { headers: fileHeaders(name) });
  } catch (e) {
    if (!(e instanceof BlobNotFoundError)) console.error("uploads: reading a private file failed", e);
    return notFound();
  }
}
