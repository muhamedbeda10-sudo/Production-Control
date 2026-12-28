import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execSync } from "node:child_process";
import JSZip from "jszip";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { ReportBook } from "@/lib/server/reports/excel";
import type { TableView } from "@/lib/domain/reports/run";

// A report's file written on its own thread (#1423): the built worker writes the very file the server writes, and one
// that fails leaves the server to write it.
vi.mock("server-only", () => ({}));
const errors: string[] = [];
vi.mock("@/lib/server/errorLog", () => ({ logError: (place: string) => { errors.push(place); } }));

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const table: TableView = { type: "table", id: "t", columns: [{ field: "a", label: "A", format: "text", align: "left" }, { field: "n", label: "N", format: "number", align: "right" }], rows: [{ cells: [{ v: "x", t: "x" }, { v: 3, t: "3" }] }], more: 0 } as unknown as TableView;
const book: ReportBook = { title: "Production", slug: "production", scope: "14 Dec", filters: "", base: "https://atc.test", madeAt: new Date("2026-12-15T10:00:00Z"), by: null, pages: [{ id: "main", title: "Summary", sections: [{ views: [table], failed: [] }] }] };
let home = "";

beforeAll(() => {
  home = mkdtempSync(path.join(tmpdir(), "book-thread-"));
  mkdirSync(path.join(home, "scripts/dist"), { recursive: true });
  // the app's own command, so the test stands for the file the image holds
  execSync("npx esbuild scripts/book-worker.ts --bundle --platform=node --format=cjs --target=node22 --conditions=react-server --external:exceljs --log-level=error --outfile=" + path.join(home, "scripts/dist/book-worker.cjs"), { cwd: ROOT });
  symlinkSync(path.join(ROOT, "node_modules"), path.join(home, "node_modules"));
  vi.spyOn(process, "cwd").mockReturnValue(home);
  vi.stubEnv("NODE_ENV", "production");
});
afterAll(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); rmSync(home, { recursive: true, force: true }); });

/** The words of every part of the file but the moment it was made. */
async function parts(bytes: Uint8Array): Promise<Record<string, string>> {
  const zip = await JSZip.loadAsync(bytes), out: Record<string, string> = {};
  for (const name of Object.keys(zip.files)) if (name !== "docProps/core.xml" && !zip.files[name].dir) out[name] = await zip.file(name)!.async("string");
  return out;
}

describe("a report's file on a thread of its own", () => {
  it("is the file the server writes, two asked at once too", async () => {
    const [{ bookOf }, { reportWorkbookOf }] = await Promise.all([import("@/lib/server/reports/bookThread"), import("@/lib/server/reports/excel")]);
    const [a, b, here] = await Promise.all([bookOf(book), bookOf(book), reportWorkbookOf(book)]);
    expect(await parts(a)).toEqual(await parts(here));
    expect(await parts(b)).toEqual(await parts(here));
    expect(errors).toEqual([]);
  }, 30_000);

  it("is written by the server when the thread fails, and the error is kept", async () => {
    const { bookOf } = await import("@/lib/server/reports/bookThread");
    writeFileSync(path.join(home, "scripts/dist/book-worker.cjs"), "process.exit(0)");
    expect(Object.keys(await parts(await bookOf(book)))).toContain("xl/workbook.xml");
    expect(errors).toEqual(["report file: written in the server instead"]);
  }, 30_000);
});
