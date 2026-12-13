import "server-only";
import { userMessage } from "@/lib/server/errors";
import type { ReadResult, ReadTool } from "./types";

// How a read tool hands its answer to the assistant: the data as JSON with
// long lists cut, and a failure as words, never a throw.

/** The most rows one list of a read carries. */
export const LIST_MAX = 150;
/** A list cut to its first rows (LIST_MAX, or the fewer a read asks for), each mapped, with how many more there are. */
export const capped = <T, U>(rows: readonly T[], f: (r: T) => U, max = LIST_MAX) => ({ rows: rows.slice(0, max).map(f), ...(rows.length > max ? { more: rows.length - max } : {}) });

/** An answer with its long lists cut to their first rows, at any depth ({rows, more}). */
function trimmed(o: unknown): unknown {
  if (Array.isArray(o)) return o.length > LIST_MAX ? { rows: o.slice(0, LIST_MAX).map(trimmed), more: o.length - LIST_MAX } : o.map(trimmed);
  if (o && typeof o === "object") return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, trimmed(v)]));
  return o;
}

export const json = (o: unknown, links?: ReadResult["links"]): ReadResult => ({ ok: true, text: JSON.stringify(trimmed(o)), ...(links ? { links } : {}) });

/** A tool's run whose failure (a service down, a refusal) is a result in words — "Could not <what>: …". */
export function guarded<I>(run: ReadTool<I>["run"], what: string): ReadTool<I>["run"] {
  return async (input, ctx) => {
    try {
      return await run(input, ctx);
    } catch (e) {
      return { ok: false, text: userMessage(e, what) };
    }
  };
}
