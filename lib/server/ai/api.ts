import "server-only";
import { randomUUID } from "node:crypto";
import type { AiSettings, User } from "@prisma/client";
import { prisma } from "@/lib/db";
import { hiddenTabsOf, userPerms } from "@/lib/server/auth";
import { getAiSettings, hasApiKey } from "@/lib/server/ai/access";
import { decideAiAction } from "@/lib/server/ai/actions";
import { AI_ACTIONS, checkToolInput, toolsFor } from "@/lib/server/ai/tools";
import { toolAllowed, type ReadResult } from "@/lib/server/ai/tools/types";
import { aiVisible } from "@/lib/domain/ai";
import { factoryDayISO } from "@/lib/domain/dates";
import type { ProductLine } from "@/lib/domain/lines";

// The app's API (ADR 0075): the assistant's own tools, for a program that carries an account's token
// (lib/server/apiTokens.ts). Nothing of its own: a read answers what the screens show (the tool's loader), a change is
// a card prepared by the screen's own review and saved, once approved, by the screen's own write as that account
// (ADR 0061). The same switches and rights decide as in the chat: the assistant on for the account, the tools open to
// it, each checked on its input's line.

type Answer = { status: number; body: unknown };
const refused = (status: number, code: string, error: string): Answer => ({ status, body: { error, code } });

/** A card made through the API is marked so on its model-call id: only those are the API's to decide. */
const API_CARD = "api_";

const ASSISTANT_OFF = "The assistant is off for this account, and the API is the assistant's tools: tick it on Users (AI assistant) or on AI settings.";

/** Whether the assistant is on for the account: the same gate the chat and an approved card pass. */
async function assistantOn(user: User, settings: AiSettings): Promise<boolean> {
  const access = await prisma.aiAccess.findUnique({ where: { userId: user.id } });
  return aiVisible({ isOwner: user.isOwner, hasKey: hasApiKey(), enabled: settings.enabled, access });
}

/** The tools this account may call now (proposals left out while the owner has paused them), or null when the
 *  assistant is off for it. */
async function toolsOf(user: User) {
  const settings = await getAiSettings();
  if (!(await assistantOn(user, settings))) return null;
  const hidden = hiddenTabsOf(user);
  return { tools: toolsFor({ hidden, actionsPaused: settings.actionsPaused, user }), hidden };
}

/** The account the token works as: who, its rights, whether the assistant (so the API) is on for it. */
export async function apiMe(user: User): Promise<Answer> {
  const open = await toolsOf(user);
  return {
    status: 200,
    body: {
      id: user.id, name: user.name, email: user.email, owner: user.isOwner, admin: user.isAdmin,
      rights: [...userPerms(user)].sort(), hiddenScreens: [...hiddenTabsOf(user)].sort(),
      assistant: !!open,
      tools: open ? { read: open.tools.filter((t) => t.kind === "read").length, propose: open.tools.filter((t) => t.kind === "propose").length } : null,
    },
  };
}

/** The tools open to the account: what each does and the JSON Schema of its input. */
export async function apiToolList(user: User): Promise<Answer> {
  const open = await toolsOf(user);
  if (!open) return refused(403, "forbidden", ASSISTANT_OFF);
  return { status: 200, body: { tools: open.tools.map((t) => ({ name: t.name, kind: t.kind, title: t.title, description: t.description, domain: t.domain ?? null, input: t.schema })) } };
}

/** A tool's answer as the API gives it: the tool's text (read as JSON when it is JSON); a proposal's card with the
 *  API's own sentence in place of the one written for the chat's model. */
function answerOf(r: ReadResult): Record<string, unknown> {
  if (r.action) {
    const c = r.action;
    const text = `Card #${c.id} prepared: "${c.title}". Nothing has changed yet: POST /api/v1/cards/${c.id} with {"approve": true} runs it (today only, while its data still reads as the card shows), {"approve": false} closes it.`;
    return { ok: r.ok, text, data: null, links: r.links ?? [], card: c };
  }
  let data: unknown = null;
  try {
    data = JSON.parse(r.text);
  } catch {
    // a sentence: `text` carries it
  }
  return { ok: r.ok, text: r.text, data, links: r.links ?? [], card: null };
}

/** Run one tool as the account. A proposal answers its card: nothing changes until it is decided (apiDecide). */
export async function apiRunTool(user: User, name: string, raw: Record<string, unknown>, line: ProductLine | null): Promise<Answer> {
  const open = await toolsOf(user);
  if (!open) return refused(403, "forbidden", ASSISTANT_OFF);
  const tool = open.tools.find((t) => t.name === name);
  if (!tool) return refused(404, "not-found", `There is no tool "${name}" open to this account: GET /api/v1/tools lists the ones that are.`);
  const checked = checkToolInput(tool, raw);
  if (!checked.ok) return refused(400, "invalid", `Invalid input: ${checked.error}`);
  // a key held per line (a parts map's): the account's right on the input's line
  if (!toolAllowed(tool, user, checked.input)) return refused(403, "forbidden", "Not among this account's rights on that line.");
  const now = new Date();
  const ctx = { user, hidden: open.hidden, now, todayISO: factoryDayISO(now), conversationId: null, line: line ?? undefined, toolUseId: `${API_CARD}${randomUUID()}` };
  let r: ReadResult;
  try {
    r = await tool.run(checked.input, ctx);
  } catch (e) {
    // the error stays in the server's log: the caller gets a fixed sentence (ADR 0075)
    console.error(`API: ${name} failed`, e);
    r = { ok: false, text: "The look-up failed on the server. Nothing was changed; try again, or narrow the input." };
  }
  return { status: r.ok ? 200 : 422, body: answerOf(r) };
}

/** Approve or reject a card the API made for this account: approved, the change runs as the account (the data still
 *  as the card read it), through the screen's own write. A card of the account's chat or WhatsApp waits for the
 *  person's own tap. */
export async function apiDecide(user: User, id: number, approve: boolean): Promise<Answer> {
  const row = await prisma.aiAction.findFirst({ where: { id, userId: user.id }, select: { toolUseId: true } });
  if (!row) return refused(404, "not-found", "That card is not there (or is not this account's).");
  if (!row.toolUseId?.startsWith(API_CARD)) return refused(403, "forbidden", "That card was made in the app's chat or on WhatsApp: the person decides it there.");
  const settings = await getAiSettings();
  if (approve && !(await assistantOn(user, settings))) return refused(403, "forbidden", ASSISTANT_OFF);
  if (approve && settings.actionsPaused) return refused(409, "conflict", "The owner has paused the assistant's changes: nothing it prepares runs until they switch it back on.");
  const r = await decideAiAction(user, id, approve, AI_ACTIONS);
  return r.ok ? { status: 200, body: { card: r.card } } : refused(409, "conflict", r.error);
}
