// The limits of one AI read of files (the papers of Read papers, a plan, a daily sheet): what one request may carry and
// how many model calls of it run at once — so a burst of uploads cannot run far past the AI caps before its cost is
// counted (with the per-person lock and the reserved cost, lib/server/ai/chatReservation.ts reserveRead).

/** Model calls of one read running at once; the rest wait their turn. */
export const READ_PARALLEL = 4;
/** Pages one PDF may have, and all the PDFs of one read together. */
export const READ_MAX_PDF_PAGES = 100;
export const READ_MAX_TOTAL_PAGES = 200;

/** A PDF's page count, read from its page objects; null when they are packed out of sight (a compressed object
 *  stream) and cannot be counted without a PDF reader. */
export function pdfPages(bytes: Uint8Array): number | null {
  const text = new TextDecoder("latin1").decode(bytes);
  const n = (text.match(/\/Type\s*\/Page(?![A-Za-z])/g) ?? []).length;
  return n > 0 ? n : null;
}

/** Each item through `fn`, at most `limit` at a time, the results in the items' order. `fn` never throws here: it
 *  answers for its own failure. */
export async function mapPool<T, R>(items: readonly T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  return out;
}
