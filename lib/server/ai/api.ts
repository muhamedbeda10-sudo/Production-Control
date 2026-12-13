import "server-only";
import type { User } from "@prisma/client";
import { hiddenTabsOf, userPerms } from "@/lib/server/auth";
import { getAiSettings } from "@/lib/server/ai/access";
import { decideAiAction } from "@/lib/server/ai/actions";
import { AI_ACTIONS, checkToolInput, toolsFor } from "@/lib/server/ai/tools";
import { toolAllowed, type AiTool } from "@/lib/server/ai/tools/types";
import { factoryDayISO } from "@/lib/domain/dates";
import type { ProductLine } from "@/lib/domain/lines";
import type { AiActionCard } from "@/lib/domain/aiActions";

// The app's API (ADR 0075): the assistant's own tools, for a program that carries an account's token
// (lib/server/apiTokens.ts). Nothing of its own: a read answers what the screens show (the tool's loader), a change is
// a card prepared by the screen's own review and saved, once approved, by the screen's own write as that account
// (ADR 0061). The same rights decide as in the chat: the tools open to the account, each checked on its input's line.

type Answer = { status: number; body: unknown };
const refused = (status: number, code: string, error: string): Answer => ({ status, body: { error, code } });

/** The tools this account may call now (proposals left out while the owner has paused them). */
async function toolsOf(user: User): Promise<{ tools: AiTool[]; hidden: ReadonlySet<string> }> {
  const hidden = hiddenTabsOf(user);
  const { actionsPaused } = await getAiSettings();
  return { tools: toolsFor({ hidden, actionsPaused, user }), hidden };
}

/** The account the token works as: who, its rights, how many tools it has. */
export async function apiMe(user: User): Promise<Answer> {
  const { tools } = await toolsOf(user);
  return {
    status: 200,
    body: {
      id: user.id, name: user.name, email: user.email, owner: user.isOwner, admin: user.isAdmin,
      rights: [...userPerms(user)].sort(), hiddenScreens: [...hiddenTabsOf(user)].sort(),
      tools: { read: tools.filter((t) => t.kind === "read").length, propose: tools.filter((t) => t.kind === "propose").length },
    },
  };
}

/** The tools open to the account: what each does and the JSON Schema of its input. */
export async function apiToolList(user: User): Promise<Answer> {
  const { tools } = await toolsOf(user);
  return { status: 200, body: { tools: tools.map((t) => ({ name: t.name, kind: t.kind, title: t.title, description: t.description, domain: t.domain ?? null, input: t.schema })) } };
}

/** A tool's answer as the API gives it: the tool's text, and that text read as JSON when it is JSON. */
function answerOf(r: { ok: boolean; text: string; links?: { label: string; href: string }[]; action?: AiActionCard }): Record<string, unknown> {
  let data: unknown = null;
  try {
    data = JSON.parse(r.text);
  } catch {
    // a sentence: `text` carries it
  }
  return { ok: r.ok, text: r.text, data, links: r.links ?? [], card: r.action ?? null };
}

/** Run one tool as the account. A proposal answers its card: nothing changes until it is decided (apiDecide). */
export async function apiRunTool(user: User, name: string, raw: Record<string, unknown>, line: ProductLine | null): Promise<Answer> {
  const { tools, hidden } = await toolsOf(user);
  const tool = tools.find((t) => t.name === name);
  if (!tool) return refused(404, "not-found", `There is no tool "${name}" open to this account: GET /api/v1/tools lists the ones that are.`);
  const checked = checkToolInput(tool, raw);
  if (!checked.ok) return refused(400, "invalid", `Invalid input: ${checked.error}`);
  // a key held per line (a parts map's): the account's right on the input's line
  if (!toolAllowed(tool, user, checked.input)) return refused(403, "forbidden", "Not among this account's rights on that line.");
  const now = new Date();
  // a failed look-up is an answer, as in the chat (lib/server/ai/agent.ts)
  const r = await tool.run(checked.input, { user, hidden, now, todayISO: factoryDayISO(now), conversationId: null, line: line ?? undefined })
    .catch((e: unknown) => ({ ok: false, text: `The look-up failed: ${e instanceof Error ? e.message : String(e)}` }));
  return { status: r.ok ? 200 : 422, body: answerOf(r) };
}

/** Approve or reject a card this account's token made: approved, the change runs as the account (the data still as
 *  the card read it), through the screen's own write. */
export async function apiDecide(user: User, id: number, approve: boolean): Promise<Answer> {
  const r = await decideAiAction(user, id, approve, AI_ACTIONS);
  return r.ok ? { status: 200, body: { card: r.card } } : refused(404, "not-found", r.error);
}
