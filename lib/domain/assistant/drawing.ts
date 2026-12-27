// A drawing the assistant makes in its own shape (#1384, Beda 27-12: "any shape, colours and drawings"): HTML and SVG
// with no script, its figures the app's symbols. The app puts the figures in, and shows it in a frame that can neither
// run nor fetch anything.

import { Refused } from "./ask";
import type { Ledger } from "./ledger";
import type { Spoken } from "./spoken";

export const DRAWING_MOST = 24_000;
/** The colours of the page a drawing takes, light and dark: name for the model, token of the design system. */
export const DRAWING_COLORS: Readonly<Record<string, string>> = {
  ink: "--hd-text", muted: "--hd-muted", line: "--hd-border", ground: "--hd-surface", soft: "--hd-bg", track: "--hd-track", brand: "--hd-brand", good: "--hd-success-fill", warn: "--hd-warning-fill", bad: "--hd-danger-fill",
  hue1: "--hd-hue-1", hue2: "--hd-hue-2", hue3: "--hd-hue-3", hue4: "--hd-hue-4", hue5: "--hd-hue-5",
};

const TAGS = new Set("a abbr b bdi br caption circle clippath code col colgroup dd defs div dl dt ellipse em figcaption figure footer g h1 h2 h3 h4 header hr i li line lineargradient marker mask ol p path pattern polygon polyline radialgradient rect section small span stop strong style sub sup svg symbol table tbody td text textpath tfoot th thead title tr tspan u ul use".split(" "));
const DENIED: readonly [RegExp, string][] = [
  [/<!|<\?|\/\*/, "comments and declarations"], [/[\s/"']on[a-z]+\s*=/i, "handlers such as onclick"], [/\b(?:src|srcset|srcdoc|action|formaction|poster|background)\s*=/i, "anything fetched"],
  [/url\(\s*(?!["']?#)/i, "url() of anything but its own parts"], [/@import|@font-face|expression\(|javascript:|-moz-binding|image-set|(?<![-\w])(?:image|src)\(/i, "imports and scripts"], [/\bhref\s*=\s*(?!["']#)/i, "links"], [/&#|\\[0-9a-f]/i, "characters written by their number"],
];
const DIGIT = /[0-9٠-٩۰-۹]/;

/** The drawing with the real figures and names in it, or why it cannot be shown. Each figure used stands as a number too,
 *  in a variable of its symbol, so that a length follows it: width: calc(var(--a7) / var(--a9) * 100%). */
export function drawingOf(html: string, ledger: Ledger, spoken: Spoken): string {
  for (const [tag] of [...html.matchAll(/<\/?\s*([a-zA-Z][\w:-]*)/g)].map((m) => [m[1].toLowerCase()])) if (!TAGS.has(tag)) throw new Refused(`<${tag}> cannot stand in a drawing. Use plain HTML and SVG with style.`);
  for (const [bad, what] of DENIED) if (bad.test(html)) throw new Refused(`A drawing cannot hold ${what}.`);
  const styles = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join("\n");
  // what a style writes on the page is words like any other
  for (const [, said] of `${styles} ${html}`.matchAll(/(?<![-\w])content\s*:\s*([^;}]*)/gi)) if (!/^(?:none|normal|(["'])[^"'\p{N}]*\1)\s*(?:!important\s*)?["']?$/iu.test(said.trim())) throw new Refused("A style writes only plain words without a figure. Write a figure as a symbol in the drawing.");
  for (const [, name, said] of html.matchAll(/\s(title|aria-[a-z]+|alt|label)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi)) if (DIGIT.test(said)) throw new Refused(`"${name}" holds a figure. Write it as a symbol between the tags.`);
  const words = html.replace(/<style[^>]*>[\s\S]*?<\/style>/gi, " ").replace(/<[^>]*>/g, "\n");
  if (/[<>]/.test(words)) throw new Refused("A tag of the drawing is not closed.");
  if (!words.trim()) throw new Refused("The drawing has no words.");
  if (/<ol\b|list-style[^;}]*(?:decimal|roman|alpha|arabic)/i.test(html)) throw new Refused("A numbered list writes figures of its own. Use ul, or steps with names.");
  for (const line of words.split("\n")) if (line.trim()) spoken.text(line, ledger);
  if (/<[^>]*\[\[[^>]*>/.test(html)) throw new Refused("A symbol stands between tags, never inside one. A length takes var(--a7).");
  const used = new Set([...`${html}`.matchAll(/var\(\s*--(a\d+)\s*[,)]/g)].map((m) => m[1])), values: string[] = [];
  for (const s of used) {
    const v = ledger.figureOf(s)?.v;
    if (typeof v !== "number") throw new Refused(`var(--${s}) is no figure of this talk.`);
    values.push(`--${s}:${v}`);
  }
  const safe = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  // each stands apart from the words around it (first strong isolate), or a figure, a model and "يوم" change places
  const filled = html.replace(/\[\[[^\]]*\]\]/g, (s) => `\u2068${safe(ledger.filled(s))}\u2069`);
  return values.length ? `<style>:root{${values.join(";")}}</style>${filled}` : filled;
}

/** The whole page of the frame. */
export function drawingPage(html: string, look: { rtl: boolean; colors: Record<string, string>; font: string; dark: boolean }): string {
  const plain = (s: string) => s.replace(/[<>{};]/g, "");
  const vars = Object.entries(look.colors).map(([k, v]) => `--${k}:${plain(v)}`).join(";");
  return `<!doctype html><html dir="${look.rtl ? "rtl" : "ltr"}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><style>`
    + `:root{${vars};color-scheme:${look.dark ? "dark" : "light"}}*{box-sizing:border-box}html{background:var(--ground)}body{margin:0;padding:14px;color:var(--ink);font:14px/1.5 ${plain(look.font)};font-variant-numeric:tabular-nums;overflow-wrap:break-word}svg{max-width:100%;height:auto}svg text{fill:currentColor}h1,h2,h3,h4,p,ul{margin:0}`
    + `</style></head><body>${html}</body></html>`;
}
