import "server-only";
import { unstable_rethrow } from "next/navigation";
import type { User } from "@prisma/client";
import type { z } from "zod";
import { getCurrentUser, requireAdmin, requireOwner, requirePerm } from "@/lib/server/auth";
import { requireCan } from "@/lib/server/access";
import { UserError, isUniqueViolation, userMessage } from "@/lib/server/errors";
import type { Action as MatrixAction } from "@/lib/domain/access";
import type { ProductLine } from "@/lib/domain/lines";
import { NOT_SIGNED_IN, RESULT_STATUS, type Failed, type Refused, type Result, type ResultCode } from "@/lib/domain/result";

// One way to build a server action (ADR 0035, docs/errors.md, #288): `action(schema, access, fn, what)` parses the
// input (an object or a form's FormData) with a zod schema from lib/schemas/, checks access through the gates that
// exist (the matrix's requireCan, or requireOwner / requireAdmin / requirePerm until those move onto it), runs `fn`,
// and answers ONE shape, `Result<T>` (lib/domain/result.ts): `{ ok: true, data }` or `{ ok: false, error, code,
// fields? }`. Nothing is thrown to the client and nothing answers `null`: a refusal written for the person is a
// `UserError` thrown in `fn` (its code and fields kept), anything else goes through `userMessage`. A refusal that carries
// what the screen shows beside its sentence (a plan file's issues, Record papers' flags) is `return refuse(error, detail)`.

/** Who may run an action. `can` is the access matrix (lib/domain/access.ts) and the way forward; the others are the
 *  gates that exist today: any signed-in account on its own things, the owner, an admin, a catalogue key. `public` is
 *  the sign-in alone. */
export type Access<I> =
  | "public"
  | "signedIn"
  | "owner"
  | "admin"
  | { perm: string }
  | { can: MatrixAction; line?: (input: I) => ProductLine | null };

/** What `fn` is handed besides its input: the signed-in account (none for a public action, which reads no session). */
type Ctx<A> = A extends "public" ? { user: null } : { user: User };

/** The text of an input that failed its schema, when its own message is not a sentence for the person. */
export const INVALID_INPUT = "Some of what was sent is not valid: refresh the page and try again.";

const failed = (error: string, code: ResultCode, fields?: Record<string, string>): Failed => (fields ? { ok: false, error, code, fields } : { ok: false, error, code });
const isSentence = (s: string) => s.length <= 240 && /^[A-Z0-9][^\n]*[.!?]$/.test(s);

/** A form's fields as an object (a name sent more than once: a list), for the schema to read. */
export function formObject(fd: FormData): Record<string, FormDataEntryValue | FormDataEntryValue[]> {
  const out: Record<string, FormDataEntryValue | FormDataEntryValue[]> = {};
  for (const key of new Set(fd.keys())) {
    const all = fd.getAll(key);
    out[key] = all.length > 1 ? all : all[0];
  }
  return out;
}

/** A schema's refusal: each field's first message, and the first that reads as a sentence (else INVALID_INPUT). */
export function invalidOf(error: z.ZodError): Failed {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.map(String).join(".") || "_";
    fields[key] ??= isSentence(issue.message) ? issue.message : INVALID_INPUT;
  }
  const own = error.issues.map((i) => i.message).find(isSentence);
  return failed(own ?? INVALID_INPUT, "invalid", fields);
}

/** A refusal with its detail, returned by an action's `fn`: `return refuse("The file cannot go in as it is:", { issues })`.
 *  The wrapper answers it as `{ ok: false, error, code, detail }` (`Refused<D>`, lib/domain/result.ts). */
export class Refusal<D> {
  /** Makes the class nominal: an action's own data is never taken for a refusal. */
  readonly #refusal = true;
  constructor(readonly error: string, readonly detail: D, readonly code: ResultCode = "invalid") {}
}
export const refuse = <D>(error: string, detail: D, code?: ResultCode) => new Refusal(error, detail, code);

/** What an action answers on success (its `fn`'s value, a refusal left out), and the detail its refusals carry. */
type DataOf<R> = Exclude<R, Refusal<unknown>>;
type DetailOf<R> = R extends Refusal<infer D> ? D : never;

/** The refusal of a gate that exists today (requirePerm / requireAdmin answer an error string; the owner's names `what`). */
async function gateOf<I>(access: Access<I>, line: ProductLine | null, what: string): Promise<Failed | null> {
  if (access === "public" || access === "signedIn") return null;
  if (access === "owner" || access === "admin" || "perm" in access) {
    const g = access === "owner" ? await requireOwner() : access === "admin" ? await requireAdmin() : await requirePerm(access.perm);
    if (g.user) return null;
    if (g.error === undefined) return failed(NOT_SIGNED_IN, "auth");
    return failed(access === "owner" ? `Only the owner may ${what}.` : g.error, "forbidden");
  }
  const g = await requireCan(access.can, line);
  return g.ok ? null : failed(g.error, g.code);
}

/** Builds a server action: `export const saveX = action(schema, access, async (input, { user }) => …, "save the X")`.
 *  `what` is the action as the person sees it, in the infinitive ("save the flag"): the sentence of an error nobody
 *  wrote for the person names it (`userMessage`). Next's redirect / notFound pass through. */
export function action<S extends z.ZodType, A extends Access<z.output<S>>, R>(
  schema: S,
  access: A,
  fn: (input: z.output<S>, ctx: Ctx<A>) => Promise<R>,
  what: string,
): (input: z.input<S> | FormData) => Promise<Result<DataOf<R>, DetailOf<R>>> {
  return async (raw) => {
    try {
      const user = access === "public" ? null : await getCurrentUser();
      if (!user && access !== "public") return failed(NOT_SIGNED_IN, "auth");
      // the right first, so a person without it is told so whatever they sent; a gate that needs the input's line after it
      const lineOf = typeof access === "object" && "can" in access ? access.line : undefined;
      const before = lineOf ? null : await gateOf(access, null, what);
      if (before) return before;
      const parsed = schema.safeParse(raw instanceof FormData ? formObject(raw) : raw);
      if (!parsed.success) return invalidOf(parsed.error);
      const after = lineOf ? await gateOf(access, lineOf(parsed.data), what) : null;
      if (after) return after;
      const out = await fn(parsed.data, { user } as Ctx<A>);
      if (out instanceof Refusal) return { ok: false, error: out.error, code: out.code, detail: out.detail } as Refused<DetailOf<R>>;
      return { ok: true, data: out as DataOf<R> };
    } catch (e) {
      unstable_rethrow(e);
      if (e instanceof UserError) return failed(e.message, e.code ?? "invalid", e.fields);
      return failed(userMessage(e, what), isUniqueViolation(e) ? "conflict" : "error");
    }
  };
}

/** A route handler's answer from a Result: its data as JSON, or `{ error, code, fields?, detail? }` with the code's status. */
export function routeResult<T, D = never>(r: Result<T, D>, init?: ResponseInit): Response {
  const headers = { "Cache-Control": "private, no-store", ...(init?.headers as Record<string, string> | undefined) };
  if (r.ok) return Response.json(r.data, { ...init, headers });
  const { error, code = "error", fields } = r;
  const detail = "detail" in r ? { detail: r.detail } : {};
  return Response.json(fields ? { error, code, fields, ...detail } : { error, code, ...detail }, { status: RESULT_STATUS[code], headers });
}
