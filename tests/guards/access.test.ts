import { describe, expect, it } from "vitest";
import { code, guard, sourceFiles } from "./ratchet";
import { ACTION_IDS } from "@/lib/domain/access";

// One access matrix (docs/permissions.md, #272, ADR 0034): every server action, route and assistant tool asks
// `requireCan` / `userCan` / `can` (or declares its `access` action) of lib/domain/access.ts. The old gates —
// requirePerm, hasPerm, canSeePath, a tool's `tabs` … — are counted per file and may only go down; a new entry point
// starts on the matrix.

const USE_SERVER = /^\s*["']use server["']/;
const ENTRY = [
  ...sourceFiles(["app", "lib"]).filter((f) => USE_SERVER.test(code(f))),
  ...sourceFiles(["app"]).filter((f) => /\/route\.ts$/.test(f)),
  ...sourceFiles(["lib/server/ai/tools"]).filter((f) => !/\/(?:index|types|result)\.ts$/.test(f)),
].sort();

// an action() built on an old gate (lib/server/action.ts): `{ perm: … }` or "admin" as its access
const OLD_GATES = /\b(?:requirePerm|requireAdmin|hasPerm|canSeePath|seesOnAnyLine|seesAnyTracker|hiddenTabsOf|canTypeAtt|mayRecordPapers)\s*\(|\btabs:\s*\[|\{\s*perm:|\baction\([^,]+,\s*["']admin["']/g;
const MATRIX_IDS = ACTION_IDS.map((a) => a.replace(".", "\\.")).join("|");
/** On the matrix: the file loads it (lib/server/access or lib/domain/access), a tool names its action, or an action()
 *  is gated by one (`{ can: … }`). A route only the planner calls, with no person signed in, is gated by the planner's
 *  key instead (`planningKeyOk`, under app/api/planning/ only; ADR 0034 addendum, Beda 11-12): the matrix is about people. */
const ON_MATRIX = new RegExp(`from\\s+["']@/lib/(?:server|domain)/access["']|\\b(?:access|can):\\s*["'](?:${MATRIX_IDS})["']`);
const PLANNER_ONLY = (f: string) => f.startsWith("app/api/planning/") && /\bplanningKeyOk\(/.test(code(f));
/** The WhatsApp channel's routes (ADR 0079): no person signed in, gated by the caller's own proof (Meta's signature over
 *  the body; the relay's key); the person it then acts for meets the matrix in each tool and card (actingAs,
 *  lib/server/auth.ts). */
/** Every action of the file is a signed-in account's on its own things: action.ts gates it (a file that gates inside,
 *  as Closing or Shifts do, is not one: it is listed by name below only when it is the account's own). */
const ALL_SIGNED_IN = { test: (src: string) => { const all = src.match(/\baction\(/g)?.length ?? 0; return all > 0 && (src.match(/\baction\([^,]+,\s*"signedIn"/g)?.length ?? 0) === all; } };
const GATED_ELSEWHERE: Record<string, { test(src: string): boolean }> = {
  "app/api/whatsapp/route.ts": /\bsignatureOk\(/,
  "app/api/whatsapp/relay/route.ts": /\brelayKeyOk\(/,
  "app/api/whatsapp/relay/senders/route.ts": /\brelayKeyOk\(/,
  // the API (ADR 0076): an account's token is the gate, then that account meets the matrix in each tool and card
  "app/api/v1/me/route.ts": /\bapiCall\(/,
  "app/api/v1/tools/route.ts": /\bapiCall\(/,
  "app/api/v1/tools/[name]/route.ts": /\bapiCall\(/,
  "app/api/v1/cards/[id]/route.ts": /\bapiCall\(/,
  "app/api/v1/files/route.ts": /\bapiCall\(/,
  // the waiting papers (ADR 0079): the token, then papers.record in lib/server/papersApi.ts
  "app/api/v1/papers/route.ts": /\bapiCall\(/,
  "app/api/v1/papers/[id]/route.ts": /\bapiCall\(/,
  "app/api/v1/papers/[id]/image/route.ts": /\bapiCall\(/,
  // the report's Excel files (#604): the token, then report.read in lib/server/reportFiles.ts
  "app/api/v1/reports/[file]/route.ts": /\bapiCall\(/,
  // a kept paper (#651): the token, then serveUpload's MAY_OPEN (log.read or papers.record) as that account
  "app/api/v1/uploads/papers/[name]/route.ts": /\bapiCall\(/,
  // ---- gates of their own, on purpose (#634) ----
  // the account's own things: its preferences, its photo, its inbox
  "app/prefs/actions.ts": ALL_SIGNED_IN,
  "app/profile/actions.ts": ALL_SIGNED_IN,
  "app/inbox/actions.ts": ALL_SIGNED_IN,
  // put a deleted row back: lib/server/auditRestore.ts checks the admin standing and the row's own table
  "app/admin/history/actions.ts": /\brestoreDeleted\(/,
  // a kept file: lib/server/uploads.ts MAY_OPEN (papers on the matrix: log.read or papers.record; photos and notes signed in)
  "app/uploads/avatars/[name]/route.ts": /\bserveUpload\(/,
  "app/uploads/notes/[name]/route.ts": /\bserveUpload\(/,
  "app/uploads/papers/[name]/route.ts": /\bserveUpload\(/,
  // a kept sheet paper's preview (the Log's paper viewer): the same MAY_OPEN through readUpload
  "app/uploads/papers/[name]/preview/route.ts": /\bservePaperPreview\(/,
  // the assistant's SQL and table guide: each table closed by the screens it belongs to (lib/server/aiClosedTables.ts)
  "lib/server/ai/tools/sql.ts": /\baiClosedTables\(/,
  "lib/server/ai/tools/guides.ts": /\baiClosedTables\(/,
};
const ELSEWHERE = (f: string) => GATED_ELSEWHERE[f]?.test(code(f)) ?? false;

const check = guard("access");

describe("one access matrix (docs/permissions.md)", () => {
  check("old-gates", ENTRY, OLD_GATES, "Gate an action, a route or a tool with requireCan / userCan (lib/server/access.ts) or a tool's `access`, not requirePerm, hasPerm, canSeePath or `tabs`.");
  check("entry-off-matrix", ENTRY, (f) => (ON_MATRIX.test(code(f)) || PLANNER_ONLY(f) || ELSEWHERE(f) ? 0 : 1), "A new server action, route or assistant tool starts on the access matrix (lib/domain/access.ts).");

  it("the scan sees the entry points (sanity)", () => {
    expect(ENTRY).toContain("app/tracker/partsMapActions.ts");
    expect(ENTRY).toContain("app/api/v1/files/route.ts");
    expect(ENTRY).toContain("lib/server/ai/tools/tracker.ts");
    expect(ENTRY.length).toBeGreaterThan(40);
    expect(ON_MATRIX.test(code("app/tracker/partsMapActions.ts"))).toBe(true);
    expect((code("app/tracker/partsMapActions.ts").match(OLD_GATES) ?? []).length).toBe(0);
  });
});
