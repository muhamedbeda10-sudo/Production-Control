import { describe, expect, it } from "vitest";
import { cleanWords, errorWords, sameError } from "./errorWords";

const thrown = (name: string, message: string, code?: string) => Object.assign(new Error(message), { name }, code ? { code } : {});

describe("what of an error is kept (ADR 0136)", () => {
  it("takes addresses, emails and keys out", () => {
    const out = cleanWords("postgresql://user:pass@db.example.test:5432/x refused for someone@example.test with Bearer abc.def and atc_0123 at 10.0.0.4:5432 token 0123456789abcdef0123456789abcdef");
    expect(out).not.toMatch(/pass|example|abc|0123|10\.0/);
    expect(out).toContain("refused for [email]");
  });
  it("takes the database's host out of Prisma's own sentence", () => {
    expect(errorWords(thrown("PrismaClientInitializationError", "\nInvalid `prisma.x.findMany()` invocation:\n\nCan't reach database server at `some-db:5432`\n\nPlease make sure your database server is running at `some-db:5432`.")).message).toBe("Can't reach database server at [address]");
  });
  it("keeps of a Prisma error what went wrong, not the call with its values", () => {
    const w = errorWords(thrown("PrismaClientKnownRequestError", 'Invalid `prisma.user.create()` invocation:\n\n{ data: { name: "A person" } }\n\nUnique constraint failed on the fields: (`name`)', "P2002"));
    expect(w).toMatchObject({ kind: "PrismaClientKnownRequestError P2002", message: "Unique constraint failed on the fields: (`name`)" });
  });
  it("a number in the message does not make it another error; the version and the place do", () => {
    const a = errorWords(new Error("row 12 of 40")), b = errorWords(new Error("row 7 of 41"));
    expect(sameError("v1", "x", a)).toBe(sameError("v1", "x", b));
    expect(sameError("v2", "x", a)).not.toBe(sameError("v1", "x", a));
    expect(sameError("v1", "y", a)).not.toBe(sameError("v1", "x", a));
  });
  it("reads whatever was thrown, and keeps it short", () => {
    expect(errorWords("x ".repeat(999)).message).toHaveLength(300);
    expect(errorWords(undefined).message).toBe("Something that is not an error was thrown");
    expect(errorWords({ secret: "s" }).message).toBe("Something that is not an error was thrown");
  });
  it("takes a host a look-up could not find out, and an IPv6 address", () => {
    expect(cleanWords("getaddrinfo ENOTFOUND some-db")).toBe("getaddrinfo ENOTFOUND [address]");
    expect(cleanWords("connect ECONNREFUSED ::1:5432")).toBe("connect ECONNREFUSED [address]");
    expect(cleanWords("from fd00:1:2::5 to 10:30")).toBe("from [address] to 10:30");
  });
  it("keeps no value of a row the database refused", () => {
    const m = errorWords(thrown("PrismaClientUnknownRequestError", 'Error occurred during query execution:\nConnectorError(ConnectorError { kind: QueryError(PostgresError { code: "23514", message: "violates check constraint \\"Target_check\\"", severity: "ERROR", detail: Some("Failing row contains (1, Some Person, 40)."), column: None }) })')).message;
    expect(m).toContain("Target_check");
    expect(m).not.toMatch(/Some Person|40/);
    expect(cleanWords("Key (name)=(Some Person) already exists")).toBe("Key [values]");
  });
  it("keeps nothing of what a parser was sent", () => {
    let e: unknown;
    try { JSON.parse("anything at all"); } catch (x) { e = x; }
    expect(errorWords(e)).toMatchObject({ kind: "SyntaxError", message: "Text that could not be read (its words are left out)" });
  });
});
