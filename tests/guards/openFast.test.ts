import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

// A page opens at once and moves without a stop (docs/performance.md, 7; #1414).
const FRAME = "app/(app)";
const files = (readdirSync(FRAME, { recursive: true }) as string[]).map((f) => f.replaceAll("\\", "/"));
/** Pages that only send on or say one line. */
const PLAIN = ["page.tsx", "reports/page.tsx", "no-access/page.tsx", "[...rest]/page.tsx", "orders/find/page.tsx"];

it("keeps no waiting page that React would hold on the screen", () => {
  expect(files.filter((f) => f.endsWith("loading.tsx"))).toEqual([]);
});
it("opens every page of the frame through opened()", () => {
  const pages = files.filter((f) => /(^|\/)page\.tsx$/.test(f) && !PLAIN.includes(f));
  expect(pages.length).toBeGreaterThan(5);
  expect(pages.filter((f) => !/return opened\(/.test(readFileSync(join(FRAME, f), "utf8")))).toEqual([]);
});
it("looks for nothing from a table's row down", () => {
  const styles = files.filter((f) => f.endsWith(".css"));
  expect(styles).toContain("pages.css");
  const said = styles.flatMap((f) => readFileSync(join(FRAME, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").match(/\btr[^\s,{>]*:has\([^{]*/g) ?? []);
  expect(said).toEqual([]);
});
