import "server-only";
import type { Effort, Used } from "@/lib/domain/assistant/money";
import type { ToolDef } from "@/lib/domain/assistant/tools";

// The way to the model (ADR 0142). The app holds no key and does not speak with the provider: it asks the relay
// (scripts/assistant-relay.ts), a small program in a container of its own, which alone has it. Without its address the
// assistant is "not connected" and the rest of the app does not notice.

export interface Block { type: string; text?: string; id?: string; name?: string; input?: unknown }
export interface Message { role: "user" | "assistant"; content: string | unknown[] }
/** `content` goes back unchanged with the next step: the model's thinking in it is valid only as it came. */
export interface Said { content: Block[]; stop: string; used: Used; /** The model that did answer, as the provider names it. */ model?: string }
export interface Provider { model: string; effort: Effort; say(asked: { system: string; tools: readonly ToolDef[]; messages: readonly Message[] }, stop?: AbortSignal): Promise<Said> }

/** It did not answer: `away` for a while, `key`, `credit` and `limit` until somebody puts it right, `fault` = it did not take what
 *  we sent. */
export class Away extends Error {
  /** `used`: what it cost all the same, as the provider counted it or guessed high from what was sent. */
  constructor(readonly why: "away" | "key" | "credit" | "limit" | "fault", readonly used: Used | null = null) { super(why); }
}

const REFUSED = ["key", "credit", "limit", "fault"] as const;

/** For one answer of the model, its thinking in it: the relay gives up before it, and says what it cost. */
const WAIT_MS = 290_000;
/** A file goes as its bytes, and is paid for as a picture: some five thousand tokens at the most; a PDF by its pages. */
const FILE = /(?<="data":")[A-Za-z0-9+/=]+/g, FILE_LETTERS = 17_500, PDF_MOST = 350_000;
/** A call that was cut off: all that was sent, as if none of it was in the provider's memory. */
const guess = (body: string): Used => ({ read: 0, written: 0, kept: Math.ceil(body.replace(FILE, (f) => "x".repeat(f.startsWith("JVBER") ? Math.min(Math.max(FILE_LETTERS, f.length / 5), PDF_MOST) : FILE_LETTERS)).length / 3.5), again: 0 });

const address = () => ({ url: (process.env.ASSISTANT_URL ?? "").trim().replace(/\/+$/, ""), secret: (process.env.ASSISTANT_SECRET ?? "").trim() });
export const connected = (): boolean => { const a = address(); return !!a.url && !!a.secret; };

export function relay(model: string, effort: Effort): Provider {
  return {
    model, effort,
    async say(asked, stop) {
      const { url, secret } = address(), wait = AbortSignal.timeout(WAIT_MS), body = JSON.stringify({ model, effort, ...asked });
      let res: Response;
      try {
        res = await fetch(`${url}/say`, { method: "POST", signal: stop ? AbortSignal.any([stop, wait]) : wait, headers: { "Content-Type": "application/json", Authorization: `Bearer ${secret}` }, body });
      } catch {
        // stopped or timed out, it was on its way; otherwise it never got there
        throw new Away("away", stop?.aborted || wait.aborted ? guess(body) : null);
      }
      const got = (await res.json().catch(() => null)) as (Partial<Said> & { why?: string }) | null;
      if (res.ok && got && Array.isArray(got.content)) return got as Said;
      throw new Away(REFUSED.find((w) => w === got?.why) ?? "away", got?.used ?? (stop?.aborted || wait.aborted ? guess(body) : null));
    },
  };
}
