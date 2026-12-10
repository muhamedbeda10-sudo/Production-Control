import "server-only";
import { NO_TOKENS, costUsd, unfinishedTokens, type AiTokens, type ApiUsage } from "@/lib/domain/ai";

// What a model call that did not finish cost. A call stopped by the person, cut by a timeout or broken off mid-stream
// is billed by the API for what it read and wrote up to then, but has no final usage to read — so its stream is
// metered as it runs (the usage its start and its deltas report, the characters it wrote, how long it ran), and the
// caps count that instead of nothing (lib/domain/ai.ts unfinishedTokens).

/** One stream event as the meter reads it (the SDK's MessageStreamEvent / BetaMessageStreamEvent). */
interface MeteredEvent {
  type: string;
  message?: { model?: string; usage?: ApiUsage };
  usage?: ApiUsage;
  delta?: object;
}

/** What an unfinished call is counted: its tokens, and the model they are priced at. */
export interface Unfinished {
  tokens: AiTokens;
  /** The model the stream said it ran on, when it started. */
  model: string | null;
  costUsd: number;
}

export interface StreamMeter {
  /** What the call is counted when it did not finish. `stopped`: it was stopped or timed out on our side (the
   *  request may have been read before anything came back); otherwise a call that never started (the API refused
   *  it) costs nothing. */
  unfinished(asked: string, stopped: boolean): Unfinished;
}

/** Meters a message stream from now on. `requestChars` is read only when needed: the request's size, for a call
 *  stopped before anything came back. */
export function meterStream(stream: { on(event: "streamEvent", listener: (e: MeteredEvent) => void): unknown }, o: { maxTokens: number; requestChars: () => number; now?: () => number }): StreamMeter {
  const now = o.now ?? Date.now;
  let usage: ApiUsage | null = null;
  let model: string | null = null;
  let startedAt = 0;
  let outChars = 0;
  stream.on("streamEvent", (e) => {
    if (e.type === "message_start") {
      startedAt = now();
      model = e.message?.model ?? null;
      usage = { ...(e.message?.usage ?? {}) };
    } else if (e.type === "message_delta" && usage && e.usage) {
      // the counters are whole-message totals, sent only when they apply: overwrite, never add
      for (const k of ["input_tokens", "output_tokens", "cache_read_input_tokens", "cache_creation_input_tokens"] as const) {
        if (e.usage[k] != null) usage[k] = e.usage[k];
      }
    } else if (e.type === "content_block_delta" && e.delta) {
      const d = e.delta as { text?: string; thinking?: string; partial_json?: string };
      outChars += (d.text ?? d.thinking ?? d.partial_json ?? "").length;
    }
  });
  return {
    unfinished(asked, stopped) {
      const tokens = unfinishedTokens({
        usage, outChars, streamMs: usage ? now() - startedAt : 0, maxTokens: o.maxTokens,
        requestChars: !usage && stopped ? o.requestChars() : 0,
      });
      return { tokens, model, costUsd: costUsd(model ?? asked, tokens) };
    },
  };
}

/** Whether a failed call was stopped, timed out or cut off on our side — the request went out and may have been read
 *  and answered — rather than refused by the API with an HTTP status (which is not billed). */
export function stoppedOnOurSide(e: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  // a status is the API's own answer to the request (APIError.status); a timeout, a lost connection or a stream that
  // broke off has none
  return typeof (e as { status?: unknown } | null)?.status !== "number";
}

/** A non-streamed call that failed: refused with a status costs nothing; one that timed out or lost its connection may
 *  have been answered in full, so it is counted at its request's size and its whole max_tokens. */
export function failedCall(e: unknown, o: { model: string; maxTokens: number; requestChars: number }): Unfinished {
  if (!stoppedOnOurSide(e)) return { tokens: NO_TOKENS, model: null, costUsd: 0 };
  const tokens = requestTokens(o.requestChars, o.maxTokens);
  return { tokens, model: null, costUsd: costUsd(o.model, tokens) };
}

/** A request's tokens at most: its size (about four characters a token) in, `outTokens` out. */
const requestTokens = (requestChars: number, outTokens: number): AiTokens => ({ ...NO_TOKENS, inputTokens: Math.ceil(requestChars / 4), outputTokens: outTokens });

/** What a request may cost at most: what a read reserves before it starts, and what a lost call is charged. */
export const requestCostUsd = (model: string, requestChars: number, outTokens: number): number => costUsd(model, requestTokens(requestChars, outTokens));

/** Tokens a file sent inline may hold: a photo about 5,000; a PDF about 1,500 a page, a page taken as 50 KB. */
const fileTokens = (mediaType: string, base64Chars: number) =>
  mediaType.startsWith("image/") ? 5_000 : Math.max(1, Math.ceil((base64Chars * 0.75) / 50_000)) * 1_500;

/** A request's size in characters (about four a token): its text as JSON, each inline file counted as the tokens it
 *  may hold rather than its encoded length. */
export function requestChars(params: unknown): number {
  let files = 0;
  const text = JSON.stringify(params, (_k, v: unknown) => {
    const src = v as { type?: unknown; media_type?: unknown; data?: unknown } | null;
    if (src && typeof src === "object" && src.type === "base64" && typeof src.data === "string") {
      files += 4 * fileTokens(String(src.media_type ?? ""), src.data.length);
      return null;
    }
    return v;
  }) ?? "";
  return text.length + files;
}
