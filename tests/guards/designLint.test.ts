import { describe, expect, it } from "vitest";
import { code, countIn, ratchet, sourceFiles } from "./ratchet";

// The UI kit (docs/design-system.md, #280): build from the kit and the tokens only. One ratchet per old pattern;
// the matching ESLint warnings sit in eslint.config.mjs (guard/ui-syntax).

const TSX = sourceFiles(["app", "components"], /\.(ts|tsx)$/);
const CSS = sourceFiles(["app", "components"], /\.css$/);
// a short all-digit one (#243) is an issue number, not a colour
const HEX = /(?<![\w&#])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|(?=\d*[a-fA-F])[0-9a-fA-F]{3,4})(?![\w-])/g;
const PALETTE = /\b(?:bg|text|border|ring|fill|stroke|from|to|via|outline|divide|accent|decoration|shadow)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/g;

/** Hex colours in CSS outside a custom property's definition (the tokens themselves are `--name: #hex`). */
const cssHex = (text: string) => text.split("\n").filter((l) => !/^\s*--[\w-]+\s*:/.test(l)).join("\n").match(HEX)?.length ?? 0;

describe("UI kit only (docs/design-system.md)", () => {
  const check = (name: string, files: string[], re: RegExp | ((t: string, f: string) => number), rule: string) =>
    it(`${name}: ${rule}`, () => ratchet("designLint", name, countIn(files, re), rule));

  check("native-select", TSX, /<select\b/g, "Use FilterSelect (components/FilterControls.tsx), not a native <select>.");
  check("unframed-table", TSX, (t) => (/\bTableFrame\b/.test(t) ? 0 : (t.match(/<table\b/g) ?? []).length), "Wrap a table in TableFrame (components/DataTable.tsx).");
  check("native-confirm", TSX, /(?<![\w.$])(?:window\.)?confirm\(\s*[`'"]/g, "Use useConfirm (components/DataTable.tsx), never the browser's confirm().");
  check("role-dialog", TSX.filter((f) => f !== "components/Modal.tsx"), /role=\{?["']dialog["']/g, "Use Modal (components/Modal.tsx) for a dialog.");
  check("native-date-input", TSX, /type=\{?["'](?:date|datetime-local|month|week)["']/g, "Use DateSlicer for a day or period.");
  check("text-px", TSX, /\btext-\[\d+(?:\.\d+)?px\]/g, "Use the type scale, not text-[Npx].");
  check("palette-class", TSX, PALETTE, "Use a semantic colour token, not a Tailwind palette class.");
  check("hex-in-code", TSX, HEX, "Use a colour token (app/globals.css), not a hex colour.");
  check("hex-in-css", CSS, cssHex, "A hex colour is defined once as a token (--name: #hex) and used through it.");

  it("the patterns match what they should (sanity)", () => {
    expect('<select value={x}>'.match(/<select\b/g)).toHaveLength(1);
    expect('if (!confirm(`Delete?`)) return; await confirm({ title })'.match(/(?<![\w.$])(?:window\.)?confirm\(\s*[`'"]/g)).toHaveLength(1);
    expect("  --brand: #123abc;\ncolor: #fff;\nborder: 1px solid #a1b2c3;".split("\n").map(cssHex)).toEqual([0, 1, 1]);
    expect("issue #243 and #fff".match(HEX)).toEqual(["#fff"]);
    expect(code("components/Modal.tsx")).toMatch(/role="dialog"|role=\{?["']dialog/);
  });
});
