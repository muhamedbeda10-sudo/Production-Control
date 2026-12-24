// What of an error is kept (ErrorLog, ADR 0136): enough to find it, nothing it should not carry. A driver's words can
// hold the database's address, the values of a call or a key, so they are cleaned before anything is stored. Pure.

export interface ErrorWords {
  kind: string;
  message: string;
  stack: string;
}

const MESSAGE_MAX = 300;
const FRAMES = 6;

/** Text with every address, email, key and long secret-looking word taken out. */
export function cleanWords(text: string): string {
  return text
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s"'`)]+/gi, "[address]")
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[email]")
    .replace(/\b(?:Bearer\s+\S+|atc_\w+)/gi, "[key]")
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b/g, "[address]")
    .replace(/(database server at\s+)[`"']?[^\s`"']+[`"']?/gi, "$1[address]")
    .replace(/\b[\w-]{32,}\b/g, "[key]");
}

/** An error in the few words kept of it. */
export function errorWords(e: unknown): ErrorWords {
  const err = e instanceof Error ? e : null;
  const code = (e as { code?: unknown } | null | undefined)?.code;
  const kind = `${err?.name ?? typeof e}${typeof code === "string" && /^[A-Z]\w{2,30}$/.test(code) ? ` ${code}` : ""}`;
  const raw = err ? err.message : typeof e === "string" ? e : "Something that is not an error was thrown";
  const lines = raw.split("\n").map((l) => l.trim()).filter(Boolean);
  // Prisma puts the call with its values first and what went wrong last
  const said = kind.startsWith("PrismaClient") ? lines.at(-1) ?? "" : lines.join(" ");
  const stack = (err?.stack ?? "").split("\n").map((l) => l.trim()).filter((l) => l.startsWith("at ") && !/node_modules|node:/.test(l)).slice(0, FRAMES).join("\n");
  return { kind: kind.slice(0, 80), message: cleanWords(said).slice(0, MESSAGE_MAX), stack: stack.slice(0, 1200) };
}

/** What makes two errors the same one: a number in the message (a row, a quantity) does not make it another. */
export const sameError = (version: string, place: string, w: ErrorWords): string => [version, place, w.kind, w.message.replace(/\d+/g, "#")].join("\n");
