import "server-only";
import type { User } from "@prisma/client";
import type { AiDomain } from "@/lib/domain/aiGuides";
import type { ObjectSchema } from "@/lib/domain/aiInput";
import type { AiPageContext } from "@/lib/domain/aiScreen";
import type { ProductLine } from "@/lib/domain/lines";

// The assistant's tools, as the app defines them. Each has the JSON Schema the
// model reads, and the app checks every call against that same schema before
// it does anything (lib/domain/aiInput.ts).
//
// The assistant is a chat that answers questions: every tool READS. It
// answers from the app's own loaders — the same numbers the screens show,
// which SQL alone often cannot reproduce (what a line still owes, the
// machine queues, a simulated week). It changes nothing in the plant's data.

export interface ToolCtx {
  /** The person the assistant works for — the effective user, their own name. */
  user: User;
  /** The screens hidden from them (tab ids). A tool on one of them is closed. */
  hidden: ReadonlySet<string>;
  now: Date;
  /** The factory's working day, Cairo time (YYYY-MM-DD). */
  todayISO: string;
  conversationId: number | null;
  line?: ProductLine;
  page?: AiPageContext | null;
  /** The what-if this chat is working on — as kept on the conversation, then
   *  the one keep_scenario keeps, for the calls after it; null for none. Only
   *  in a chat the person is in. */
  working?: WorkingScenario;
}

export interface WorkingScenario {
  scenario: unknown;
}

export interface ReadResult {
  ok: boolean;
  /** What goes back to the model — compact JSON or a short sentence. */
  text: string;
  /** Links produced by the app, not by the model, supporting this result. */
  links?: { label: string; href: string }[];
}

interface ToolBase<I> {
  name: string;
  /** A few words for the "looking up / preparing" line. */
  title: string;
  description: string;
  schema: ObjectSchema;
  /** The screens whose data it reads or changes — hidden ones close it. */
  tabs?: readonly string[];
  /** In the model's context from the first request — the tools nearly every
   *  question needs. Every other tool waits until the model finds it with the
   *  tool search (lib/server/ai/agent.ts), so its definition costs nothing
   *  until a question needs it. */
  loaded?: true;
  /** The part of the app it works in — set by the registry from its group
   *  (lib/server/ai/tools/index.ts): its first result in a chat brings that
   *  part's guide with it. */
  domain?: AiDomain;
  /** Further checks and normalising after the schema: the typed input, or what is wrong. */
  parse?(raw: Record<string, unknown>): I | string;
}

export interface ReadTool<I = Record<string, unknown>> extends ToolBase<I> {
  kind: "read";
  /** Identical successful reads may be reused within ONE model tool batch.
   * Never for a tool that changes a screen, and never across questions. */
  cacheable?: true;
  /** Runs alone, never beside the turn's other reads: it changes what they
   *  start from (the chat's working what-if). */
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
