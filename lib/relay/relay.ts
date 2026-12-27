import { timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import Anthropic from "@anthropic-ai/sdk";

// The one program that has the provider's key (ADR 0142, scripts/assistant-relay.ts). It takes a question from the app,
// which shows the secret they share, sends it on and gives the answer back. It has no database, and writes neither the
// key nor what was asked into a log. Nothing that names the factory or a person is sent beside the words themselves.
// It reads nothing of the app's code, so it starts by itself.

/** The models that may be asked: the app asks for one of them, and cannot make this program ask a dearer one. */
const MODELS: readonly string[] = ["claude-sonnet-5-6", "claude-haiku-5-5"];
/** Of one answer, its thinking in it. */
const TOKENS_MOST = 12_000;
/** Until the answer begins; it is streamed, so a long one is not cut off and paid for twice. */
const WAIT_MS = 60_000, TRIES_AGAIN = 2, BODY_MOST = 4_000_000;

export type Why = "away" | "key" | "credit" | "fault";
/** What the provider's refusal means for the app. */
export function whyOf(status: number, said: string): Why {
  if (status === 401 || status === 403) return "key";
  // the balance is used up, or the limit set at the provider itself
  if (status === 402 || (status === 400 && /credit balance|usage limit/i.test(said))) return "credit";
  return status === 408 || status === 409 || status === 429 || status >= 500 ? "away" : "fault";
}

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
    try {
      if (req.method === "GET" && req.url === "/ready") return answer(200, { ready: true });
      if (!same(req.headers.authorization ?? "", `Bearer ${secret}`)) return answer(401, { why: "fault" });
      if (req.method !== "POST" || req.url !== "/say") return answer(404, { why: "fault" });
      const { model, system, tools, messages } = await bodyOf(req);
      if (typeof model !== "string" || !MODELS.includes(model) || typeof system !== "string" || !Array.isArray(tools) || !Array.isArray(messages)) return answer(400, { why: "fault" });
      const gone = new AbortController();
      res.on("close", () => { if (!res.writableFinished) gone.abort(); }); // the person stopped it: nothing more is paid for
      const said = await client.messages.stream({
        model, max_tokens: TOKENS_MOST,
        // kept in the provider's memory: the instructions and tools from one question to the next, the talk from step to step
        system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
        cache_control: { type: "ephemeral" },
        tools: tools as Anthropic.Messages.ToolUnion[], messages: messages as Anthropic.Messages.MessageParam[],
        output_config: { effort: "medium" },
      }, { signal: gone.signal }).finalMessage();
      const u = said.usage;
      return answer(200, { content: said.content, stop: said.stop_reason ?? "", used: { read: u.input_tokens, written: u.output_tokens, kept: u.cache_creation_input_tokens ?? 0, again: u.cache_read_input_tokens ?? 0 } });
    } catch (e) {
      if (e instanceof Bad) return answer(e.status, { why: "fault" });
      if (e instanceof Anthropic.APIUserAbortError) return;
      const status = e instanceof Anthropic.APIError && typeof e.status === "number" ? e.status : 0;
      // an error in the middle of an answer comes without a status
      const why: Why = status ? whyOf(status, e instanceof Error ? e.message : "") : e instanceof Anthropic.APIError ? "away" : "fault";
      log(`the provider did not answer: ${why} ${status || (e instanceof Error ? e.name : "")}`); // its words can hold the question
      return answer(502, { why });
    }
  };
}
