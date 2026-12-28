"use client";

import { FILE_TYPES, FILES_MOST, type AskFile } from "@/lib/domain/assistant/records";

// The photos sent with a question (#1372): made small enough to travel, then kept on the server before the question goes.

/** The longest side sent: what a paper needs to be read. Of many papers each is a little smaller, so that all of them travel
 *  in one message (#1419). */
interface Size { side: number; small: number; quality: number }
const FEW: Size = { side: 2400, small: 1_200_000, quality: 0.86 }, MANY: Size = { side: 2000, small: 600_000, quality: 0.8 };
const FEW_MOST = 4;
/** Sent side by side. */
const AT_ONCE = 3;

/** The photo upright and no larger than it has to be; anything that cannot be drawn goes as it is. */
async function lighter(file: File, { side, small, quality }: Size): Promise<Blob> {
  if (!file.type.startsWith("image/")) return file;
  const drawn = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => null);
  if (!drawn) return file;
  const by = Math.min(1, side / Math.max(drawn.width, drawn.height));
  if (by === 1 && file.size <= small && FILE_TYPES.includes(file.type)) { drawn.close(); return file; }
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(drawn.width * by); canvas.height = Math.round(drawn.height * by);
  canvas.getContext("2d")!.drawImage(drawn, 0, 0, canvas.width, canvas.height);
  drawn.close();
  return (await new Promise<Blob | null>((f) => canvas.toBlob(f, "image/jpeg", quality))) ?? file;
}

/** The numbers of the files on the server in their order, or why one was not taken. `onSent`: how many are there. */
export async function keepFiles(files: readonly File[], onSent: (n: number) => void = () => {}): Promise<number[] | string> {
  if (files.length > FILES_MOST) return `At most ${FILES_MOST} files go with one question.`;
  const ids: number[] = [], size = files.length > FEW_MOST ? MANY : FEW;
  let next = 0, sent = 0, wrong = "";
  const send = async () => {
    while (next < files.length && !wrong) {
      const at = next++, f = files[at];
      const r = await fetch(`/api/assistant?name=${encodeURIComponent(f.name)}`, { method: "POST", body: await lighter(f, size) }).catch(() => null);
      const said = await r?.json().catch(() => null) as Partial<AskFile> & { error?: string } | null | undefined;
      if (!r?.ok || !said?.id) { wrong ||= `${f.name}: ${said?.error ?? "it did not reach the server. Check your connection and send it again."}`; return; }
      ids[at] = said.id; onSent(++sent);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, send));
  return wrong || ids;
}

/** Puts files into the box's own button for them, found from any part of the assistant. */
export function putFiles(at: Element, files: Iterable<File> | null): void {
  const input = boxAt(at), list = new DataTransfer();
  for (const f of files ?? []) list.items.add(f);
  if (!input || !list.files.length) return;
  input.files = list.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
}
/** Hadi's own input: the one that takes several. */
const boxAt = (at: EventTarget | null) => (at instanceof Element ? at.closest(".hd-assistant")?.querySelector<HTMLInputElement>('input[type="file"][multiple]') ?? null : null);

/** Files dropped on the panel or pasted in it go into the box as if picked with its button. Hadi's box has the button alone. */
export function takeDropped(): () => void {
  const put = (e: Event, at: DataTransfer | null) => {
    if (!boxAt(e.target) || !at?.files.length) return;
    e.preventDefault();
    putFiles(e.target as Element, at.files);
  };
  const over = (e: DragEvent) => { if (e.dataTransfer?.types.includes("Files") && boxAt(e.target)) e.preventDefault(); };
  const drop = (e: DragEvent) => put(e, e.dataTransfer);
  // cells copied from Excel come as words and as a picture of them: the words are what is meant
  const paste = (e: ClipboardEvent) => { if (!e.clipboardData?.types.includes("text/plain")) put(e, e.clipboardData); };
  document.addEventListener("dragover", over); document.addEventListener("drop", drop); document.addEventListener("paste", paste);
  return () => { document.removeEventListener("dragover", over); document.removeEventListener("drop", drop); document.removeEventListener("paste", paste); };
}
