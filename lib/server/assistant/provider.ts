import "server-only";
import type { Used } from "@/lib/domain/assistant/money";
import type { ToolDef } from "@/lib/domain/assistant/tools";

// The way to the model (ADR 0142). The app holds no key and does not speak with the provider: it asks the relay
// (scripts/assistant-relay.ts), a small program in a container of its own, which alone has it. Without its address the
// assistant is "not connected" and the rest of the app does not notice.

export interface Block { type: string; text?: string; id?: string; name?: string; input?: unknown }
export interface Message { role: "user" | "assistant"; content: string | unknown[] }
/** `content` goes back unchanged with the next step: the model's thinking in it is valid only as it came. */
export interface Said { content: Block[]; stop: string; used: Used }
export interface Provider { model: string; say(asked: { system: string; tools: readonly ToolDef[]; messages: readonly Message[] }, stop?: AbortSignal): Promise<Said> }

/** It did not answer: `away` for a while, `key` and `credit` until somebody puts it right, `fault` = it did not take what
 *  we sent. */
export class Away extends Error {
  constructor(readonly why: "away" | "key" | "credit" | "fault") { super(why); }
}

/** For one answer of the model, its thinking in it. */
const WAIT_MS = 290_000;

const address = () => ({ url: (process.env.ASSISTANT_URL ?? "").trim().replace(/\/+$/, ""), secret: (process.env.ASSISTANT_SECRET ?? "").trim() });
export const connected = (): boolean => { const a = address(); return !!a.url && !!a.secret; };

export function relay(model: string): Provider {
  return {
    model,
    async say(asked, stop) {
      const { url, secret } = address(), wait = AbortSignal.timeout(WAIT_MS);
      let res: Response;
      try {
        res = await fetch(`${url}/say`, { method: "POST", signal: stop ? AbortSignal.any([stop, wait]) : wait, headers: { "Content-Type": "application/json", Authorization: `Bearer ${secret}` }, body: JSON.stringify({ model, ...asked }) });
      } catch (e) {
        if (stop?.aborted) throw e;
        throw new Away("away");
      }
      const got = (await res.json().catch(() => null)) as (Said & { why?: string }) | null;
      if (res.ok && got && Array.isArray(got.content)) return got;
      throw new Away(got?.why === "key" || got?.why === "credit" || got?.why === "fault" ? got.why : "away");
    },
  };
}
