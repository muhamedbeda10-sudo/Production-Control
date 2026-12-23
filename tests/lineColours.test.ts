import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PRODUCT_LINES } from "@/lib/domain/lines";

// ---- Every product line has its colours, on every screen ----
// LinePicker and the Dashboard paint a line with --line-<l> (fill) and
// --line-<l>-ink (its name as text), through the .line-<l> class. A line
// added to PRODUCT_LINES without them would draw uncoloured: this fails first.

const css = readFileSync("app/(now)/globals.css", "utf8");

describe("line colours", () => {
  it.each(PRODUCT_LINES.map((l) => l.toLowerCase()))("%s has a fill, an ink, a utility and a class", (l) => {
    expect(css).toMatch(new RegExp(`--line-${l}:\\s*var\\(`));
    expect(css).toMatch(new RegExp(`--line-${l}-ink:\\s*var\\(`));
    expect(css).toContain(`--color-line-${l}: var(--line-${l});`);
    expect(css).toMatch(new RegExp(`\\.line-${l} \\{ --line: var\\(--line-${l}\\); --line-ink: var\\(--line-${l}-ink\\); \\}`));
  });
});
