// Plain text helpers shared by the screens, the schemas and the exports.

/** Cut to `max` characters, an ellipsis where cut. */
const clip = (t: string, max: number) => (t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t);

/** One line of text: no control characters, no runs of white space. */
export function oneLine(s: string, max = 200): string {
  return clip(s.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim(), max);
}
