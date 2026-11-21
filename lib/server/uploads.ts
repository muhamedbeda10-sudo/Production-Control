import "server-only";
import path from "node:path";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { BlobError, BlobNotFoundError, BlobRequestAbortedError, BlobServiceNotAvailable, BlobServiceRateLimited, del, get, put } from "@vercel/blob";
import type { User } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/server/auth";
import { contentDisposition } from "@/lib/domain/download";
import { IMAGE_EXTENSIONS, IMAGE_EXT_OF, MAX_UPLOAD_BYTES, SNIFF_BYTES, UPLOAD_TYPES, cleanUploadName, contentProblem, sniffImage, sniffUpload, uploadExt, uploadProblem } from "@/lib/domain/uploadFiles";

// Photos and files people attach — on a chat message, a task, a task's
// update, a worklist note, their own round button — stored one way for all
// of them, and opened only by someone signed in who may see them.
//
// Where they are kept:
//  - Vercel Blob when the deployment has a store. A PRIVATE store keeps them
//    behind the app: the address stored is the app's own /files/<path>, which
//    checks the session (and, for a chat or a task, that the person is in it)
//    before it reads the blob with the store's token. A store made public
//    takes public blobs only — those still work, at an unguessable address,
//    until the store is replaced by a private one (DEPLOY.md).
//  - on a machine without a store, a folder of the app's own, served by
//    app/uploads/<folder>/[name] with the same checks;
//  - on Vercel before a store is set up, photos only, kept inline in the row.
//
// Nothing is stored before its first bytes are checked against its name
// (lib/domain/uploadFiles sniffUpload): the type it is kept and served with is
// the server's, never what the browser said.

export interface StoredFile {
  url: string;
  name: string;
  size: number;
  type: string;
}

export type UploadFolder = "chat" | "tasks" | "notes" | "avatars";
export const UPLOAD_FOLDERS: readonly UploadFolder[] = ["chat", "tasks", "notes", "avatars"];
export const isUploadFolder = (v: string): v is UploadFolder => (UPLOAD_FOLDERS as readonly string[]).includes(v);

/** The app's own address of a file in a private Blob store. */
export const PRIVATE_PREFIX = "/files/";

const MAX_DB_IMAGE_BYTES = 2 * 1024 * 1024; // DB fallback: compressed images only

/** The files of a form, the empty slots left out. */
export function filesOf(fd: FormData, field = "files"): File[] {
  return fd.getAll(field).filter((f): f is File => f instanceof File && f.size > 0);
}

/** A file's bytes, checked: allowed by name and size, and its content what
 *  its name says. The type and extension it is kept under come from here.
 *  A photo-only upload (a worklist note) goes by its bytes alone: a phone or
 *  the assistant names a picture whatever it likes. */
export async function checkedUpload(f: File, imagesOnly = false): Promise<{ ok: true; bytes: Buffer; ext: string; type: string; name: string } | { ok: false; error: string }> {
  const name = cleanUploadName(f.name);
  if (imagesOnly) {
    if (f.size > MAX_UPLOAD_BYTES) return { ok: false, error: `"${name}" is larger than 10 MB.` };
    const bytes = Buffer.from(await f.arrayBuffer());
    const type = sniffImage(new Uint8Array(bytes.subarray(0, SNIFF_BYTES)));
    if (!type) return { ok: false, error: `"${name}" is not an image.` };
    return { ok: true, bytes, ext: IMAGE_EXT_OF[type], type, name };
  }
  const why = uploadProblem(f);
  if (why) return { ok: false, error: why };
  const bytes = Buffer.from(await f.arrayBuffer());
  const head = new Uint8Array(bytes.subarray(0, SNIFF_BYTES));
  const bad = contentProblem(f.name, head);
  if (bad) return { ok: false, error: bad };
  const known = sniffUpload(f.name, head)!;
  return { ok: true, bytes, ext: known.ext, type: known.type, name };
}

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
  if (process.env.VERCEL) return `data:${type};base64,${bytes.toString("base64")}`;
  const dir = path.join(/*turbopackIgnore: true*/ process.cwd(), "uploads", folder);
  await mkdir(dir, { recursive: true });
  const name = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`;
  await writeFile(path.join(dir, name), bytes);
  return `/uploads/${folder}/${name}`;
}

/** Store the files — all of them, or none: the first one refused stops it
 *  before anything is written. */
export async function storeUploads(files: readonly File[], folder: UploadFolder, opts: { imagesOnly?: boolean; noInline?: boolean } = {}): Promise<{ ok: true; files: StoredFile[] } | { ok: false; error: string }> {
  const dbImagesOnly = !process.env.BLOB_READ_WRITE_TOKEN && !!process.env.VERCEL; // ephemeral filesystem — images inline, documents refused
  // a row that must stay small takes no inline photo: refused clearly instead
  if (dbImagesOnly && opts.noInline && files.length > 0) return { ok: false, error: "Photo storage is not configured — ask the admin." };
  const checked = [];
  for (const f of files) {
    const c = await checkedUpload(f, opts.imagesOnly);
    if (!c.ok) return c;
    const image = IMAGE_EXTENSIONS.has(c.ext);
    if (dbImagesOnly) {
      if (!image) return { ok: false, error: `"${c.name}" — document storage is not configured yet (Vercel Blob); photos still work.` };
      if (c.bytes.length > MAX_DB_IMAGE_BYTES) return { ok: false, error: `"${c.name}" is too large to store without Blob storage — max 2 MB per photo.` };
    }
    checked.push(c);
  }
  const stored: StoredFile[] = [];
  for (const c of checked) {
    const url = await storeOne(folder, c.ext, c.bytes, c.type);
    stored.push({ url, name: c.name, size: c.bytes.length, type: c.type });
  }
  return { ok: true, files: stored };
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

// ---- who may open a file ----

/** Whether the person may open this stored file: signed in, and — for a chat
 *  message's or a task's file — one of the people of that message or task.
 *  A worklist note's photos and people's round buttons are for everyone
 *  signed in, as the screens that show them are. */
export async function mayOpenUpload(user: User, folder: UploadFolder, url: string): Promise<boolean> {
  if (folder === "notes" || folder === "avatars") return true;
  if (folder === "chat") {
    const m = await prisma.chatMessage.findFirst({
      where: {
        attachments: { contains: JSON.stringify(url).slice(1, -1) },
        OR: [{ fromId: user.id }, { toId: user.id }, { group: { members: { some: { userId: user.id } } } }],
      },
      select: { id: true },
    });
    return m !== null;
  }
  // a task's file: on the task itself, or on one of its updates
  const rows = await prisma.$queryRaw<{ id: number }[]>`
    SELECT t.id FROM "Task" t
    WHERE (strpos(t.attachments::text, ${url}) > 0
           OR EXISTS (SELECT 1 FROM "TaskUpdate" u WHERE u."taskId" = t.id AND strpos(u.attachments::text, ${url}) > 0))
      AND (t."createdById" = ${user.id}
           OR (t."createdById" IS NULL AND ${user.isOwner})
           OR EXISTS (SELECT 1 FROM "TaskAssignee" a WHERE a."taskId" = t.id AND a."userId" = ${user.id}))
    LIMIT 1`;
  return rows.length > 0;
}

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
  if (!user || !(await mayOpenUpload(user, folder, `/uploads/${folder}/${name}`))) return notFound();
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
  if (!user || !(await mayOpenUpload(user, folder, `${PRIVATE_PREFIX}${pathname}`))) return notFound();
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

/** Stored files read back from a JSON column — anything malformed left out. */
export function storedFilesOf(json: unknown): StoredFile[] {
  if (!Array.isArray(json)) return [];
  return json.flatMap((f) =>
    f && typeof f === "object" && typeof f.url === "string" && typeof f.name === "string"
      ? [{ url: f.url, name: f.name, size: Number(f.size) || 0, type: typeof f.type === "string" ? f.type : "application/octet-stream" }]
      : [],
  );
}
