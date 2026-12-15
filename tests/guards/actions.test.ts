import { describe, expect, it } from "vitest";
import ts from "typescript";
import { ast, guard, isServerActions, sourceFiles } from "./ratchet";

// One way to build a server action (docs/errors.md, ADR 0035, #288): every export of a "use server" file is
// `export const x = action(schema, access, fn, what)` (lib/server/action.ts), which parses its input with a zod schema,
// checks access, catches and answers the one Result shape. The exports still written by hand are counted per file and
// may only go down; a new "use server" file starts with action().

const FILES = sourceFiles(["app", "lib"]).filter(isServerActions);

const hasExport = (n: ts.Node) => ts.canHaveModifiers(n) && (ts.getModifiers(n) ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
const builtByAction = (init: ts.Expression | undefined) => !!init && ts.isCallExpression(init) && ts.isIdentifier(init.expression) && init.expression.text === "action";

/** The run-time exports of a file not built by action(): functions, constants, `export { … }` and a default. */
export function handWritten(file: string): number {
  let n = 0;
  for (const s of ast(file).statements) {
    if (ts.isFunctionDeclaration(s) && hasExport(s)) n++;
    else if (ts.isVariableStatement(s) && hasExport(s)) n += s.declarationList.declarations.filter((d) => !builtByAction(d.initializer)).length;
    else if (ts.isExportDeclaration(s) && !s.isTypeOnly) n += s.exportClause && ts.isNamedExports(s.exportClause) ? s.exportClause.elements.filter((e) => !e.isTypeOnly).length : 1;
    else if (ts.isExportAssignment(s)) n++;
  }
  return n;
}

const check = guard("actions");

describe("server actions are built by action() (docs/errors.md)", () => {
  check("hand-written", FILES, handWritten, "Build a server action with action(schema, access, fn, what) (lib/server/action.ts): a zod schema from lib/schemas/, access, and the one Result shape.");

  it("the scan sees the server actions (sanity)", () => {
    expect(FILES).toContain("app/prefs/actions.ts");
    expect(FILES.length).toBeGreaterThan(10);
    expect(handWritten("app/prefs/actions.ts")).toBe(0);
    // a module of hand-written exports is counted (lib/domain/result.ts: fieldError, NOT_SIGNED_IN, RESULT_STATUS)
    expect(handWritten("lib/domain/result.ts")).toBe(3);
  });
});
