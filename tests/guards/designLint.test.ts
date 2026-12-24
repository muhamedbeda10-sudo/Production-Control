import { describe, expect, it } from "vitest";
import { code, guard, sourceFiles } from "./ratchet";

// The UI kit (docs/design-system.md, #280): build from the kit and the tokens only. One ratchet per old pattern;
// the matching ESLint warnings sit in eslint.config.mjs (guard/ui-syntax).

const TSX = sourceFiles(["app", "components"]);
// the kit itself is where a native control, a dialog role or the theme's hex colour may live
const KIT = new Set(["components/Modal.tsx", "components/Popover.tsx", "components/dialogs.tsx", "components/primitives.tsx", "components/DataTable.tsx", "components/FilterControls.tsx", "components/Badge.tsx", "components/themeInit.ts"]);
const APP = TSX.filter((f) => !KIT.has(f));
// a picture or the web manifest carries its colours literally: an asset, not a screen
const ASSETS = new Set(["app/manifest.ts"]);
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

describe("UI kit only (docs/design-system.md)", () => {
  check("native-select", APP, /<select\b/g, "Use FilterSelect (a filter) or Select (a form field, components/primitives.tsx), not a native <select>.");
  // a table per frame: a file with more tables than frames left one out (the kit's own frames aside: TableFrame's file and the five pages' FlowTable, #1256; a new page's own small table stands in its `new-scroll`, ADR 0134; a chart drawn as a grid, the heat map, is `viz-heat`)
  check("unframed-table", TSX.filter((f) => f !== "components/DataTable.tsx" && f !== "components/flow/parts.tsx"), (f) => Math.max(0, (code(f).match(/<table\b(?! className="viz-heat")/g) ?? []).length - (code(f).match(f.startsWith("components/new/") ? /className="[^"]*\bnew-scroll\b/g : /<TableFrame\b/g) ?? []).length), "Wrap a table in TableFrame (components/DataTable.tsx).");
  check("native-confirm", APP, CONFIRM, "Use useConfirm (components/dialogs.tsx), never the browser's confirm().");
  check("role-dialog", APP, /role=\{?["']dialog["']/g, "Use Modal, Drawer (components/Modal.tsx) or FloatingPanel (components/Popover.tsx) for a dialog.");
  check("native-date-input", APP, /type=\{?["'](?:date|datetime-local|month|week)["']/g, "Use DateSlicer in a bar, DateInput (components/primitives.tsx) in a form.");
  check("hand-made-seg", APP, SEG, "Use Segmented (components/primitives.tsx) for a switch between a few choices.");
  check("hand-made-tick", APP, TICK, "Use Checkbox (components/primitives.tsx) for a tick with its words.");
  check("hand-made-pill", APP, PILL, "Use Badge (components/Badge.tsx) for a status, badgeClass on a control drawn as one.");
  check("text-px", TSX, /\btext-\[\d+(?:\.\d+)?px\]/g, "Use the type scale, not text-[Npx].");
  check("palette-class", TSX, PALETTE, "Use a semantic colour token, not a Tailwind palette class.");
  check("hex-in-code", APP.filter((f) => !ASSETS.has(f)), HEX, "Use a colour token (app/(now)/globals.css), not a hex colour.");
  check("hex-in-css", CSS, (f) => cssHex(code(f)), "A hex colour is defined once as a token (--name: #hex) and used through it.");

  it("the patterns match what they should (sanity)", () => {
    expect('if (!confirm(`Delete?`)) return; await confirm({ title })'.match(CONFIRM)).toHaveLength(1);
    expect(["  --brand: #123abc;", "color: #fff;", "border: 1px solid #a1b2c3;"].map(cssHex)).toEqual([0, 1, 1]);
    expect("issue #243 and #fff".match(HEX)).toEqual(["#fff"]);
    expect(['<span className="ms-1 pill pill-ok">', "className={`pill ${t}`}", "const pill = (", '<b className="pill-btn">'].join("\n").match(PILL)).toHaveLength(2);
    expect('<label className="flex"><input type="checkbox" checked={on} onChange={() => set(1)} /> A</label>'.match(TICK)).toHaveLength(1);
    expect(code("components/Modal.tsx")).toMatch(/role=\{?["']dialog/);
  });
});
