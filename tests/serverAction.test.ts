import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";
import { z } from "zod";

// action() and routeResult() (lib/server/action.ts, ADR 0035): every server action answers one shape, parses its
// input with its schema, checks access through the gates that exist, and turns what it throws into a sentence.

const h = vi.hoisted(() => ({ me: null as null | { id: number; name: string; isAdmin?: boolean; perms?: string[]; hidden?: string[] } }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/auth", () => ({
  getCurrentUser: async () => h.me,
  hasPerm: (u: { perms?: string[] }, k: string) => (u.perms ?? []).includes(k),
  hiddenTabsOf: (u: { hidden?: string[] }) => new Set(u.hidden ?? []),
  requireAdmin: async () => (h.me?.isAdmin ? { user: h.me } : { error: "You do not have permission for this action — ask the admin." }),
  requireOwner: async () => ({ error: "Only the owner manages users and permissions." }),
  requirePerm: async (k: string) => ((h.me?.perms ?? []).includes(k) ? { user: h.me } : { error: "You do not have permission for this action — ask the admin." }),
}));

import { action, formObject, INVALID_INPUT, refuse, routeResult } from "@/lib/server/action";
import { UserError } from "@/lib/server/errors";
import { forbiddenText } from "@/lib/server/access";
import { NOT_SIGNED_IN } from "@/lib/domain/result";
import { redirect } from "next/navigation";

const named = z.object({ name: z.string().trim().min(1, { error: "Give it a name." }), n: z.coerce.number().int() });
const echo = action(named, "signedIn", async (input, { user }) => ({ ...input, by: user.id }), "save the thing");

beforeEach(() => {
  h.me = { id: 7, name: "Mona" };
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("ADR 0035: one server action shape", () => {
  it("answers { ok: true, data } with the parsed input and the signed-in account", async () => {
    expect(await echo({ name: " A ", n: 3 })).toEqual({ ok: true, data: { name: "A", n: 3, by: 7 } });
  });

  it("reads a form's FormData with the same schema (a name sent twice: a list)", async () => {
    const fd = new FormData();
    fd.set("name", "B");
    fd.set("n", "4");
    expect(await echo(fd)).toEqual({ ok: true, data: { name: "B", n: 4, by: 7 } });
    fd.append("x", "1");
    fd.append("x", "2");
    expect(formObject(fd)).toEqual({ name: "B", n: "4", x: ["1", "2"] });
  });

  it("refuses without a session in the one wording, before anything runs", async () => {
    h.me = null;
    const fn = vi.fn();
    expect(await action(named, "signedIn", fn, "x")({ name: "A", n: 1 })).toEqual({ ok: false, code: "auth", error: NOT_SIGNED_IN });
    expect(fn).not.toHaveBeenCalled();
  });

  it("refuses an input that fails its schema: the schema's sentence, the fields it names, else the generic sentence", async () => {
    expect(await echo({ name: "  ", n: 1 })).toEqual({ ok: false, code: "invalid", error: "Give it a name.", fields: { name: "Give it a name." } });
    expect(await echo({ name: "A", n: "x" as unknown as number })).toEqual({ ok: false, code: "invalid", error: INVALID_INPUT, fields: { n: INVALID_INPUT } });
  });

  it("checks access through the matrix (with the input's line) and the gates that exist", async () => {
    const mark = action(z.object({ line: z.enum(["TR", "LV"]) }), { can: "partsMap.edit", line: (i) => i.line }, async () => 1, "mark");
    h.me = { id: 7, name: "Mona", perms: ["plans.import"] };
    expect(await mark({ line: "TR" })).toEqual({ ok: true, data: 1 });
    expect(await mark({ line: "LV" })).toEqual({ ok: false, code: "forbidden", error: forbiddenText("partsMap.edit") });
    expect(await action(named, "admin", async () => 1, "x")({ name: "A", n: 1 })).toMatchObject({ ok: false, code: "forbidden" });
    expect(await action(named, { perm: "plans.import" }, async () => 1, "x")({ name: "A", n: 1 })).toEqual({ ok: true, data: 1 });
    // the owner's gate says what only the owner may do (Admin → Feature flags: "Only the owner may save the flag.")
    expect(await action(named, "owner", async () => 1, "save the flag")({ name: "A", n: 1 })).toEqual({ ok: false, code: "forbidden", error: "Only the owner may save the flag." });
  });

  it("tells whom lacks the right so, whatever they sent (the gate before the schema, unless it needs the input's line)", async () => {
    expect(await action(named, "admin", async () => 1, "x")({ name: "", n: 1 })).toMatchObject({ ok: false, code: "forbidden" });
  });

  it("a public action reads no session", async () => {
    h.me = null;
    expect(await action(named, "public", async (_, { user }) => user, "x")({ name: "A", n: 1 })).toEqual({ ok: true, data: null });
  });

  it("turns what fn throws into a refusal: a UserError as written (its code), a duplicate key as conflict, anything else one sentence", async () => {
    const throwing = (e: unknown) => action(named, "signedIn", async () => { throw e; }, "save the thing")({ name: "A", n: 1 });
    expect(await throwing(new UserError("Reload, then try again.", "stale"))).toEqual({ ok: false, code: "stale", error: "Reload, then try again." });
    expect(await throwing(new UserError("Tick one."))).toEqual({ ok: false, code: "invalid", error: "Tick one." });
    const dup = new Prisma.PrismaClientKnownRequestError("Unique constraint failed on the fields: (`email`)", { code: "P2002", clientVersion: "test" });
    expect(await throwing(dup)).toEqual({ ok: false, code: "conflict", error: "Could not save the thing — a row with the same key is already there. Refresh the page and check it." });
    expect(await throwing(new TypeError("x is undefined"))).toEqual({ ok: false, code: "error", error: "Could not save the thing — the server did not finish it. Check the records, then try again." });
  });

  it("a refusal that carries its detail: refuse() answers { ok: false, error, code, detail }, typed by what fn returns", async () => {
    const check = action(named, "signedIn", async ({ n }) => (n > 1 ? refuse("The file cannot go in as it is:", { issues: ["row 3: no MO"] }) : { added: n }), "check");
    const bad = await check({ name: "A", n: 2 });
    expect(bad).toEqual({ ok: false, code: "invalid", error: "The file cannot go in as it is:", detail: { issues: ["row 3: no MO"] } });
    if (!bad.ok && "detail" in bad) expect(bad.detail.issues).toHaveLength(1);
    expect(await check({ name: "A", n: 1 })).toEqual({ ok: true, data: { added: 1 } });
    const flagged = action(named, "signedIn", async () => refuse("2 rows are already recorded.", { log: [true] }, "conflict"), "record")({ name: "A", n: 1 });
    expect(await flagged).toMatchObject({ ok: false, code: "conflict", detail: { log: [true] } });
  });

  it("lets Next's redirect through", async () => {
    const go = action(named, "public", async (): Promise<never> => redirect("/"), "sign in");
    await expect(go({ name: "A", n: 1 })).rejects.toMatchObject({ digest: expect.stringMatching(/^NEXT_REDIRECT/) });
  });

  it("routeResult: the data as JSON, a refusal as { error, code, fields? } with its status", async () => {
    const ok = routeResult({ ok: true, data: { a: 1 } });
    expect([ok.status, await ok.json(), ok.headers.get("cache-control")]).toEqual([200, { a: 1 }, "private, no-store"]);
    for (const [code, status] of [["auth", 401], ["forbidden", 403], ["invalid", 400], ["stale", 409], ["conflict", 409], ["error", 500]] as const) {
      const r = routeResult({ ok: false, error: "No.", code });
      expect([r.status, await r.json()]).toEqual([status, { error: "No.", code }]);
    }
    expect(await routeResult({ ok: false, error: "No.", code: "invalid", fields: { a: "Bad." } }).json()).toEqual({ error: "No.", code: "invalid", fields: { a: "Bad." } });
    expect(await routeResult<number, string[]>({ ok: false, error: "No.", code: "invalid", detail: ["row 3"] }).json()).toEqual({ error: "No.", code: "invalid", detail: ["row 3"] });
  });
});
