import { describe, expect, it } from "vitest";
import { code, guard, sourceFiles } from "./ratchet";

// The UI kit (docs/design-system.md, #280): build from the kit and the tokens only. One ratchet per old pattern;
// the matching ESLint warnings sit in eslint.config.mjs (guard/ui-syntax).

const TSX = sourceFiles(["app", "components"]);
const APP = TSX;
// a picture or the web manifest carries its colours literally: an asset, not a screen
// the browser paints its own bars with these before a stylesheet is there
const ASSETS = new Set(["app/manifest.ts", "app/(phone)/layout.tsx"]);
const CSS = sourceFiles(["app", "components"], /\.css$/);
// a short all-digit one (#243) is an issue number, not a colour
const HEX = /(?<![\w&#])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|(?=\d*[a-fA-F])[0-9a-fA-F]{3,4})(?![\w-])/g;
const PALETTE = /\b(?:bg|text|border|ring|fill|stroke|from|to|via|outline|divide|accent|decoration|shadow)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/g;
const CONFIRM = /(?<![\w.$])(?:window\.)?confirm\(\s*[`'"]/g;
// the segmented switch's class typed by hand: Segmented draws it
const SEG = /(?<=["'`](?:[^"'`\n]*\s)?)seg(?=[\s"'`])/g;
// a <label> around a checkbox: a tick with its words is the kit's Checkbox (a table row's tick stays a bare input)
const TICK = /<label\b[^>]*>\s*<input\s+(?:[\w-]+=(?:"[^"]*"|\{[^{}]*\})\s+)*type="checkbox"/g;
// the pill class typed by hand: a status is the kit's Badge (or badgeClass on a control drawn as one)
const PILL = /(?<=["'`](?:[^"'`\n]*\s)?)pill(?=[\s"'`])/g;
const TOKEN_LINE = /^\s*--[\w-]+\s*:.*$/gm;

/** Hex colours in CSS outside a custom property's definition (the tokens themselves are `--name: #hex`). */
const cssHex = (text: string) => text.replace(TOKEN_LINE, "").match(HEX)?.length ?? 0;

const check = guard("designLint");

/** Tables drawn by hand that no `new-scroll` holds. */
const bareTables = (s: string) => Math.max(0, (s.match(/<table\b(?! className="viz-heat")/g) ?? []).length - (s.match(/className="[^"]*\bnew-scroll\b/g) ?? []).length);

describe("UI kit only (docs/design-system.md)", () => {
  check("native-select", APP, /<select\b/g, "Use Hadi's Select, MultiSelect or Combobox, not a native <select>.");
  // a file with more tables than scrolling frames left one out; a chart drawn as a grid, the heat map, is `viz-heat`
  check("unframed-table", TSX, (f) => bareTables(code(f)), "Use Hadi's DataTable; a small table of the page's own stands in a `new-scroll`.");
  check("native-confirm", APP, CONFIRM, "Use Hadi's useConfirm, never the browser's confirm().");
  check("role-dialog", APP, /role=\{?["']dialog["']/g, "Use Hadi's Dialog or SidePanel.");
  check("native-date-input", APP, /type=\{?["'](?:date|datetime-local|month|week)["']/g, "Use Hadi's DateInput or DateRange.");
  check("hand-made-seg", APP, SEG, "Use Hadi's Segmented for a switch between a few choices.");
  check("hand-made-tick", APP, TICK, "Use Hadi's Checkbox for a tick with its words.");
  check("hand-made-pill", APP, PILL, "Use Hadi's Status or Badge.");
  check("text-px", TSX, /\btext-\[\d+(?:\.\d+)?px\]/g, "Use the type scale, not text-[Npx].");
  check("palette-class", TSX, PALETTE, "Use a semantic colour token, not a Tailwind palette class.");
  check("hex-in-code", APP.filter((f) => !ASSETS.has(f)), HEX, "Use a colour token (components/charts/charts.css or Hadi's), not a hex colour.");
  check("hex-in-css", CSS, (f) => cssHex(code(f)), "A hex colour is defined once as a token (--name: #hex) and used through it.");

  it("the patterns match what they should (sanity)", () => {
    expect(bareTables('<div className="new-scroll"><table className="x"></table></div><table>')).toBe(1);
    expect('if (!confirm(`Delete?`)) return; await confirm({ title })'.match(CONFIRM)).toHaveLength(1);
    expect(["  --brand: #123abc;", "color: #fff;", "border: 1px solid #a1b2c3;"].map(cssHex)).toEqual([0, 1, 1]);
    expect("issue #243 and #fff".match(HEX)).toEqual(["#fff"]);
    expect(['<span className="ms-1 pill pill-ok">', "className={`pill ${t}`}", "const pill = (", '<b className="pill-btn">'].join("\n").match(PILL)).toHaveLength(2);
    expect('<label className="flex"><input type="checkbox" checked={on} onChange={() => set(1)} /> A</label>'.match(TICK)).toHaveLength(1);
  });
});
