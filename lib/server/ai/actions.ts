import "server-only";
import type { Prisma, User } from "@prisma/client";
import { prisma } from "@/lib/db";
import { hiddenTabsOf } from "@/lib/server/auth";
import { forbiddenText } from "@/lib/server/access";
import { runViaAi } from "@/lib/server/auditActor";
import { revalidatePath } from "next/cache";
import { UserError, userMessage } from "@/lib/server/errors";
import { actionCard, actionExpiry, actionStatus, STUCK_ERROR, type AiActionCard } from "@/lib/domain/aiActions";
import { checkToolInput } from "./input";
import { toolAllowed, toolOpen, type ActionDef, type AnyActionDef, type Proposal, type ReadResult, type ReadTool, type ToolCtx } from "./tools/types";

// The assistant's one way to change anything: a proposal. Its tool prepares a
// card (an AiAction row, status "proposed") and changes nothing; the chat
// shows the card under the answer. The person taps Approve or Reject; approved,
// the app checks the data still reads as it did when the card was made, then
// runs the change AS THAT PERSON (their permissions decide: no assistant-only
// rights, ADR 0061) through the screen's own write, marked as the assistant's. The row is the
// record of what it did (Change history, as "AI action"); its outcome is told
// to the assistant at the person's next question.

/** A proposal as the model's tool: it prepares the card and saves it, nothing more. */
export function proposeTool<I>(def: ActionDef<I>): ReadTool<I> & { action: ActionDef<I> } {
  return {
    kind: "propose", serial: true, name: def.name, title: def.title, description: def.description, schema: def.schema,
    ...(def.tabs ? { tabs: def.tabs } : {}), ...(def.access ? { access: def.access } : {}), ...(def.line ? { line: def.line } : {}), ...(def.parse ? { parse: def.parse } : {}),
    action: def,
    status: () => `Preparing a card: ${def.title}`,
    async run(input: I, ctx: ToolCtx): Promise<ReadResult> {
      // the person's own rights (ADR 0061): a change they may not make is not prepared for them
      if (def.access && !toolAllowed(def, ctx.user, input)) return { ok: false, text: `${forbiddenText(def.access)} Tell the person; the assistant cannot do it for them.` };
      let proposal: Proposal | string;
      try {
        proposal = await def.prepare(input, ctx);
      } catch (e) {
        // a screen's check that names each field (a library row's cells) says which, for the model to fix
        const fields = e instanceof UserError && e.fields ? ` ${Object.entries(e.fields).map(([k, v]) => `${k}: ${v}`).join("; ")}` : "";
        return { ok: false, text: `${userMessage(e, "prepare the card")}${fields}` };
      }
      if (typeof proposal === "string") return { ok: false, text: proposal };
      const row = await runViaAi(() => prisma.aiAction.create({
        data: {
          userId: ctx.user.id, toolUseId: ctx.toolUseId ?? null, tool: def.name,
          input: input as Prisma.InputJsonValue, title: proposal.title, summary: proposal.summary, changes: proposal.changes as unknown as Prisma.InputJsonValue,
          risk: proposal.risk, snapshot: proposal.snapshot as Prisma.InputJsonValue, expiresAt: actionExpiry(ctx.todayISO),
        },
      }));
      return {
        ok: true,
        text: `Card #${row.id} prepared: "${proposal.title}". NOTHING has changed yet: POST /api/v1/cards/${row.id} with {"approve": true} runs it (today only, while its data still reads as the card shows), {"approve": false} closes it.`,
        action: actionCard(row, ctx.now),
      };
    },
  };
}

// on the process: the pages and the API are bundled apart, and each would have a turn of its own
const turn = globalThis as unknown as { cardTurn?: Promise<unknown> };
/** The longest a card waits for the one before it: one that never ends does not stop the papers after it. */
const TURN_MS = 60_000;
/** After the one before it, whether that one was saved or refused. */
function inTurn<T>(run: () => Promise<T>): Promise<T> {
  const mine = (turn.cardTurn ?? Promise.resolve()).then(run);
  let bell: ReturnType<typeof setTimeout>;
  turn.cardTurn = Promise.race([mine.catch(() => undefined), new Promise((go) => { bell = setTimeout(go, TURN_MS); })]).finally(() => clearTimeout(bell));
  return mine;
}

type Decided = { ok: true; card: AiActionCard } | { ok: false; error: string };

/** The person's tap on a card: Approve runs the change as them, Reject closes it.
 *  Only their own card, once (a second tap reads the outcome of the first). */
export async function decideAiAction(user: User, id: number, approve: boolean, defs: ReadonlyMap<string, AnyActionDef>, now = new Date()): Promise<Decided> {
  const find = () => prisma.aiAction.findFirst({ where: { id, userId: user.id } });
  const row = await find();
  if (!row) return { ok: false, error: "That card is not there any more." };
  const card = (r: NonNullable<typeof row>): Decided => ({ ok: true, card: actionCard(r, now) });
  // a run that never reported back is written down as failed when it is tapped again
  if (row.status === "executing" && actionStatus(row, now) === "failed") {
    await prisma.aiAction.updateMany({ where: { id, status: "executing" }, data: { status: "failed", error: STUCK_ERROR } });
    return card((await find()) ?? row);
  }
  if (row.status !== "proposed") return card(row);
  // moves the card on from "proposed" — only once, whoever taps first
  const claim = async (data: Prisma.AiActionUpdateManyMutationInput) => (await prisma.aiAction.updateMany({ where: { id, status: "proposed" }, data })).count === 1;
  const finish = async (data: Prisma.AiActionUpdateInput) => card(await prisma.aiAction.update({ where: { id }, data }));
  if (row.expiresAt && row.expiresAt.getTime() <= now.getTime()) {
    await claim({ status: "expired" });
    return card((await find()) ?? row);
  }
  if (!approve) {
    await claim({ status: "rejected", decidedAt: now });
    return card((await find()) ?? row);
  }
  const def = defs.get(row.tool);
  if (!def) return { ok: false, error: "The app no longer has this change — ask the assistant again." };
  const hidden = hiddenTabsOf(user);
  if (!toolOpen(def, hidden)) return { ok: false, error: "Your account no longer has the screen this change is made on." };
  const checked = checkToolInput(def, row.input);
  if (!checked.ok) return { ok: false, error: "The card no longer fits the app — ask the assistant again." };
  if (def.access && !toolAllowed(def, user, checked.input)) return { ok: false, error: forbiddenText(def.access) };
  if (!(await claim({ status: "executing", decidedAt: now }))) return card((await find()) ?? row);
  const snapshot = (row.snapshot ?? {}) as Record<string, unknown>;
  let result: string;
  const run = async (): Promise<{ changed: string } | { result: string }> => {
    const changed = def.recheck ? await def.recheck(checked.input, snapshot) : null;
    // the screen's own write, as this person, marked in Change history as made through the assistant (ADR 0061)
    return changed ? { changed } : { result: await runViaAi(() => def.execute(checked.input, user, snapshot)) };
  };
  try {
    const end = await (def.alone ? inTurn(run) : run());
    if ("changed" in end) return await finish({ status: "stale", error: end.changed.slice(0, 1000) });
    result = end.result;
  } catch (e) {
    // the save's own stale check: the data moved since the card was made
    const stale = e instanceof UserError && e.code === "stale";
    return finish({ status: stale ? "stale" : "failed", error: userMessage(e, "make the change").slice(0, 1000) });
  }
  // the change is made: the screens it moves are refreshed, and its record is tried twice, never turned into a failure
  for (const path of def.screens ?? []) revalidatePath(path);
  const done = { status: "executed", executedAt: new Date(), result: result.slice(0, 2000) };
  return finish(done).catch(() => finish(done));
}
