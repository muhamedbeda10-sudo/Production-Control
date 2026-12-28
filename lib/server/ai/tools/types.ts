import "server-only";
import type { User } from "@prisma/client";
import type { Beside, Rows } from "@/lib/server/paperHold";
import type { Fixed } from "@/lib/domain/assistant/corrections";
import type { AiDomain } from "@/lib/domain/aiGuides";
import type { ObjectSchema } from "@/lib/domain/aiInput";
import type { ProductLine } from "@/lib/domain/lines";
import type { AiActionCard, AiActionChange } from "@/lib/domain/aiActions";
import { canSee, type Action } from "@/lib/domain/access";
import { userCan } from "@/lib/server/access";

// The API's tools, which the assistant beside the pages uses too. Each has the
// JSON Schema its caller reads, and the app checks every call against that same
// schema before it does anything (lib/domain/aiInput.ts).
//
// Most READ, from the app's own loaders: the same numbers the screens show, which
// SQL alone often cannot reproduce (what a line still owes). The one way a tool
// changes anything is a PROPOSAL (kind "propose", lib/server/ai/actions.ts): a
// card the person approves; only then does the app make the change, as that person.

export interface ToolCtx {
  /** The person the assistant works for — the effective user, their own name. */
  user: User;
  /** The screens hidden from them (tab ids). A tool on one of them is closed. */
  hidden: ReadonlySet<string>;
  now: Date;
  /** The factory's working day on the factory clock (YYYY-MM-DD). */
  todayISO: string;
  line?: ProductLine;
  /** The model's call being run — a proposal's card is placed by it. */
  toolUseId?: string;
  /** A paper whose card shows its rows (#1419): what is recorded already is held back on it, not refused; the papers that
   *  wait beside it are compared with it too. */
  papersBeside?: readonly Beside[];
  /** Rows recorded from the papers after it that the person said are another work than its own. */ papersApart?: Rows;
  /** What the person put right on this paper so far (#1427). */ fixed?: readonly Fixed[];
}

export interface ReadResult {
  ok: boolean;
  /** What goes back to the model — compact JSON or a short sentence. */
  text: string;
  /** Links produced by the app, not by the model, supporting this result. */
  links?: { label: string; href: string }[];
  /** A proposal's approval card, for the chat to show. */
  action?: AiActionCard;
}

interface ToolBase<I> {
  name: string;
  /** A few words for the "looking up / preparing" line. */
  title: string;
  description: string;
  schema: ObjectSchema;
  /** The screens whose data it reads or changes — hidden ones close it. */
  tabs?: readonly string[];
  /** What it does in the access matrix (lib/domain/access.ts): a person who does not see where that lives has it
   *  closed. Tools move here from `tabs` in batches (#272). */
  access?: Action;
  /** The product line the input works on, when `access` is held per line (a parts map's): the person's right on that
   *  line is checked, not on any of theirs. */
  line?(input: I): ProductLine | null;
  /** The part of the app it works in — set by the registry from its group
   *  (lib/server/ai/tools/index.ts): its first result in a chat brings that
   *  part's guide with it. */
  domain?: AiDomain;
  /** Further checks and normalising after the schema: the typed input, or what is wrong. */
  parse?(raw: Record<string, unknown>): I | string;
}

export interface ReadTool<I = Record<string, unknown>> extends ToolBase<I> {
  /** "propose": its run prepares an approval card and changes nothing (proposeTool). */
  kind: "read" | "propose";
  /** Identical successful reads may be reused within ONE model tool batch.
   * Never for a tool that changes a screen, and never across questions. */
  cacheable?: true;
  /** Runs alone, never beside the turn's other reads: it changes what they
   *  start from. */
  serial?: true;
  /** The line shown while it runs (defaults to the title). */
  status?(input: I): string;
  run(input: I, ctx: ToolCtx): Promise<ReadResult>;
}

// The registry holds tools of many input types; each is called only with
// input its own schema and parse produced.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyReadTool = ReadTool<any>;
export type AiTool = AnyReadTool;

/** What a proposal shows the person, and the data it was made on. */
export interface Proposal {
  title: string;
  summary: string;
  changes: AiActionChange[];
  risk: "low" | "high";
  /** The data as it read when the card was made: approved, the change runs only while it still reads so. */
  snapshot: Record<string, unknown>;
}

/** A change the assistant may propose. Its card waits for the person; approved,
 *  the app checks the data still reads as the snapshot, then runs it as them. */
export interface ActionDef<I = Record<string, unknown>> extends Omit<ToolBase<I>, "loaded"> {
  /** The card, or why the change cannot be proposed now (a sentence for the model). */
  prepare(input: I, ctx: ToolCtx): Promise<Proposal | string>;
  /** The screens whose figures an approved change moves: refreshed once it is made (the screen's own write does the same). */
  screens?: readonly string[];
  /** null while the data reads as the snapshot; else what changed. Left out: the save's own stale check decides. */
  recheck?(input: I, snapshot: Record<string, unknown>): Promise<string | null>;
  /** One press of it at a time, its recheck and its save together: what the first one saves, the second one's recheck
   *  sees (two devices, one paper, #1419). */
  alone?: true;
  /** Make the change as this person, on the data of the snapshot: what it did, in one sentence. A refusal throws; a
   *  UserError with code "stale" (the data moved since the card) puts the card out of date. */
  execute(input: I, by: User, snapshot: Record<string, unknown>): Promise<string>;
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyActionDef = ActionDef<any>;

/** Whether the person holds the tool's key, on the line its input works on (ADR 0061: their own rights, nothing more). */
export function toolAllowed<I>(t: Pick<ToolBase<I>, "access" | "line">, user: User, input?: I): boolean {
  return !t.access || userCan(user, t.access, input !== undefined && t.line ? t.line(input) : null);
}

/** Whether a tool (or a proposal's change) is open to someone with these screens hidden: none of its `tabs` hidden,
 *  and where its `access` action lives seen. */
export function toolOpen(t: Pick<ToolBase<unknown>, "tabs" | "access">, hidden: ReadonlySet<string>): boolean {
  return !t.tabs?.some((x) => hidden.has(x)) && (!t.access || canSee(hidden, t.access));
}
