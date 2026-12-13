import "server-only";

/** A request's body, read whole up to `max` bytes; null past it. A chunked body (no content-length) is counted as it
 *  comes, so an upload past the cap is never held whole in memory (audit SEC-7). */
export async function cappedBody(request: Request, max: number): Promise<ArrayBuffer | null> {
  if (Number(request.headers.get("content-length") ?? 0) > max) return null;
  if (!request.body) return new ArrayBuffer(0);
  const parts: Uint8Array[] = [];
  let size = 0;
  const reader = request.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.byteLength;
  }
  return out.buffer;
}
