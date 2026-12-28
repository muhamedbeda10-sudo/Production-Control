import { timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import Anthropic from "@anthropic-ai/sdk";

// The one program that has the provider's key (ADR 0142, scripts/assistant-relay.ts). It takes a question from the app,
// which shows the secret they share, sends it on and gives the answer back. It has no database, and writes neither the
// key nor what was asked into a log. Nothing that names the factory or a person is sent beside the words themselves.
// It reads nothing of the app's code, so it starts by itself.

/** The models that may be asked: the app asks for one of them, and cannot make this program ask a dearer one. */
const MODELS: readonly string[] = ["claude-sonnet-5-6", "claude-haiku-5-5"];
const EFFORTS = ["low", "medium", "high"] as const;
/** Of one answer, its thinking in it. */
const TOKENS_MOST = 12_000;
/** Until the answer begins; it is streamed, so a long one is not cut off and paid for twice. `ALL_MS`: until it ends,
 *  before the app itself stops waiting (lib/server/assistant/provider.ts). */
const WAIT_MS = 60_000, ALL_MS = 270_000, TRIES_AGAIN = 2, /* a talk with the photos sent in it */ BODY_MOST = 30_000_000;

export type Why = "away" | "key" | "credit" | "limit" | "fault";
/** What the provider's refusal means for the app. */
export function whyOf(status: number, said: string): Why {
  if (status === 401 || status === 403) return "key";
  // the limit set at the provider itself is raised there; a balance that is used up is topped up
  if ((status === 400 || status === 402) && /usage limit/i.test(said)) return "limit";
  if (status === 402 || (status === 400 && /credit balance/i.test(said))) return "credit";
  // it did not take what was sent; anything else is not about the question
  return status === 400 || status === 413 || status === 422 ? "fault" : "away";
}

const usedOf = (u: Anthropic.Messages.Usage) => ({ read: u.input_tokens, written: u.output_tokens, kept: u.cache_creation_input_tokens ?? 0, again: u.cache_read_input_tokens ?? 0 });

export type Client = Pick<Anthropic, "messages">;
export const clientOf = (apiKey: string): Client => new Anthropic({ apiKey, authToken: null, timeout: WAIT_MS, maxRetries: TRIES_AGAIN });

const same = (a: string, b: string): boolean => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
class Bad extends Error { constructor(readonly status: number) { super(String(status)); } }

async function bodyOf(req: IncomingMessage): Promise<Record<string, unknown>> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const p of req as AsyncIterable<Buffer>) {
    if ((size += p.length) > BODY_MOST) throw new Bad(413);
    parts.push(p);
  }
  try {
    const got: unknown = JSON.parse(Buffer.concat(parts).toString("utf8"));
    if (got && typeof got === "object" && !Array.isArray(got)) return got as Record<string, unknown>;
  } catch { /* answered below */ }
  throw new Bad(400);
}

export function handler(secret: string, client: Client, log: (line: string) => void = console.error) {
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const answer = (status: number, body: unknown) => {
      if (res.writableEnded || res.destroyed) return;
      res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" }).end(JSON.stringify(body));
    };
    const gone = new AbortController();
    let stream: ReturnType<Client["messages"]["stream"]> | null = null;
    try {
      if (req.method === "GET" && req.url === "/ready") return answer(200, { ready: true });
      if (!same(req.headers.authorization ?? "", `Bearer ${secret}`)) return answer(401, { why: "key" });
      if (req.method !== "POST" || req.url !== "/say") return answer(404, { why: "away" });
      const { model, effort = "medium", system, tools, messages } = await bodyOf(req), how = EFFORTS.find((x) => x === effort);
      if (typeof model !== "string" || !MODELS.includes(model) || !how || typeof system !== "string" || !Array.isArray(tools) || !Array.isArray(messages)) return answer(400, { why: "fault" });
      res.on("close", () => { if (!res.writableFinished) gone.abort(); }); // the person stopped it: nothing more is paid for
      stream = client.messages.stream({
        model, max_tokens: TOKENS_MOST,
        // kept in the provider's memory: the instructions and tools from one question to the next, the talk from step to step
        system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
        cache_control: { type: "ephemeral" },
        tools: tools as Anthropic.Messages.ToolUnion[], messages: messages as Anthropic.Messages.MessageParam[],
        output_config: { effort: how },
      }, { signal: AbortSignal.any([gone.signal, AbortSignal.timeout(ALL_MS)]) });
      const said = await stream.finalMessage();
      return answer(200, { content: said.content, stop: said.stop_reason ?? "", used: usedOf(said.usage), /* the one that did answer */ model: said.model });
    } catch (e) {
      if (e instanceof Bad) return answer(e.status, { why: "fault" });
      if (gone.signal.aborted) return;
      const status = e instanceof Anthropic.APIError && typeof e.status === "number" ? e.status : 0;
      // an error in the middle of an answer comes without a status, and what was written until then is paid for
      const why: Why = status ? whyOf(status, e instanceof Error ? e.message : "") : "away", begun = stream?.currentMessage?.usage;
      log(`the provider did not answer: ${why} ${status || (e instanceof Error ? e.name : "")}`); // its words can hold the question
      return answer(502, { why, ...(begun ? { used: usedOf(begun) } : {}) });
    }
  };
}
