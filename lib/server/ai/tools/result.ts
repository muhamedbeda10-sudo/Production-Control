import "server-only";
import { userMessage } from "@/lib/server/errors";
import type { ReadResult, ReadTool } from "./types";
import { LIST_MAX } from "./worklists";

// How a read tool hands its answer to the assistant: the data as JSON with
// long lists cut, and a failure as words, never a throw.

/** An answer with its long lists cut to their first rows, at any depth — the worklists' shape ({rows, more}). */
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
