import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import Anthropic from "@anthropic-ai/sdk";
import { handler, whyOf, type Client } from "./relay";

const SECRET = "s".repeat(32);
const OPEN: Server[] = [];
afterEach(() => { for (const s of OPEN.splice(0)) s.close(); });

/** The relay before a stand-in for the provider. */
async function relay(finalMessage: () => Promise<unknown>, currentMessage?: unknown) {
  const asked: { body: Record<string, unknown>; signal?: AbortSignal }[] = [], logs: string[] = [];
  const client = { messages: { stream: (body: Record<string, unknown>, o: { signal?: AbortSignal }) => { asked.push({ body, signal: o.signal }); return { finalMessage, currentMessage }; } } } as unknown as Client;
  const h = handler(SECRET, client, (l) => logs.push(l)), server = createServer((q, r) => void h(q, r));
  OPEN.push(server);
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const say = (body: unknown, secret = SECRET, signal?: AbortSignal) => fetch(`${url}/say`, { method: "POST", headers: { Authorization: `Bearer ${secret}` }, body: typeof body === "string" ? body : JSON.stringify(body), signal });
  return { url, asked, logs, say };
}
const QUESTION = { model: "claude-sonnet-5-6", system: "rules", tools: [], messages: [{ role: "user", content: "the question" }] };
const refused = (status: number, message: string) => () => Promise.reject(Anthropic.APIError.generate(status, { error: { message } }, message, new Headers()));

describe("the relay (ADR 0142)", () => {
  it("sends a question on and gives the answer back with what it used", async () => {
    const r = await relay(async () => ({ content: [{ type: "text", text: "x" }], stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 2, cache_creation_input_tokens: 3, cache_read_input_tokens: null } }));
    expect(await (await r.say(QUESTION)).json()).toEqual({ content: [{ type: "text", text: "x" }], stop: "end_turn", used: { read: 1, written: 2, kept: 3, again: 0 } });
    expect(r.asked[0].body).toMatchObject({ model: "claude-sonnet-5-6", output_config: { effort: "medium" }, max_tokens: 12_000 });
    expect(Object.keys(r.asked[0].body)).not.toContain("metadata");
    expect((await fetch(`${r.url}/ready`)).status).toBe(200);
    // another effort when the app asks for one, never one it does not know, and the model that really answered
    const by = await relay(async () => ({ model: "claude-haiku-5-5", content: [], stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } }));
    expect(await (await by.say({ ...QUESTION, effort: "high" })).json()).toMatchObject({ model: "claude-haiku-5-5" });
    expect(by.asked[0].body).toMatchObject({ output_config: { effort: "high" } });
    expect((await by.say({ ...QUESTION, effort: "endless" })).status).toBe(400);
  });

  it("asks nobody without the secret, with another model, or with a body that is no question", async () => {
    const r = await relay(async () => ({}));
    const shut = await r.say(QUESTION, "wrong");
    expect([shut.status, await shut.json()]).toEqual([401, { why: "key" }]);
    expect((await r.say({ ...QUESTION, model: "claude-opus-5-6" })).status).toBe(400);
    expect((await r.say("no json")).status).toBe(400);
    expect((await r.say("x".repeat(30_100_000))).status).toBe(413);
    expect(r.asked).toEqual([]);
  });

  it.each([[401, "invalid x-api-key", "key"], [400, "Your credit balance is too low", "credit"], [400, "You have reached your specified API usage limits", "limit"], [402, "billing", "credit"], [529, "overloaded", "away"], [404, "model", "away"], [400, "messages.1: thinking blocks", "fault"]])(
    "%i %s is %s, and the log holds neither the question nor the provider's words", async (status, message, why) => {
      const r = await relay(refused(status, message));
      expect(await (await r.say(QUESTION)).json()).toEqual({ why });
      expect(whyOf(status, message)).toBe(why);
      expect(r.logs.join()).not.toMatch(/question|balance|thinking|api-key/);
    });

  it("an answer that broke off says what it cost until then", async () => {
    const r = await relay(refused(529, "overloaded"), { usage: { input_tokens: 5, output_tokens: 6 } });
    expect(await (await r.say(QUESTION)).json()).toEqual({ why: "away", used: { read: 5, written: 6, kept: 0, again: 0 } });
  });

  it("lets go of the provider when the person stops", async () => {
    const r = await relay(() => new Promise(() => {})), stop = new AbortController();
    const waiting = r.say(QUESTION, SECRET, stop.signal).catch(() => "stopped");
    while (!r.asked.length) await new Promise((ok) => setTimeout(ok, 5));
    stop.abort();
    expect(await waiting).toBe("stopped");
    await expect.poll(() => r.asked[0].signal?.aborted).toBe(true);
  });
});
