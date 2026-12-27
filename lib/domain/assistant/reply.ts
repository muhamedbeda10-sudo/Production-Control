// The model's last words taken apart (ADR 0142): the answer itself, the choices it asks the person to make, the
// questions that may come next and the talk's title, each on a line of its own behind the answer.

import { cutTo } from "./words";

/** One way to answer what it asked back (#1384): what the button says, and what it means. */
export interface Choice { label: string; note?: string }
export interface Reply { words: string; next: string[]; title: string; choices: Choice[] }

const NEXT = /^\**next\**:\**\s*(.*)$/i, CHOICES = /^\**choices\**:\**\s*(.*)$/i, TITLE = /^\**title\**:\**\s*(.*)$/i;
const NEXT_MOST = 3, LONG = 160, TITLE_LONG = 80, CHOICES_MOST = 4;

export function takenApart(said: string): Reply {
  const lines = said.trim().split("\n");
  let next: string[] = [], choices: Choice[] = [], title = "";
  while (lines.length) {
    const line = lines[lines.length - 1].trim();
    const n = NEXT.exec(line), c = CHOICES.exec(line), t = TITLE.exec(line);
    if (n) next = n[1].split("|").map((x) => x.trim()).filter((x) => x && x.length <= LONG).slice(0, NEXT_MOST);
    else if (c) choices = c[1].split("|").map((x) => x.split("::").map((y) => y.trim())).filter(([label]) => label && label.length <= LONG).slice(0, CHOICES_MOST)
      .map(([label, note]) => ({ label, ...(note && { note: cutTo(note, LONG) }) }));
    else if (t) title = cutTo(t[1].trim(), TITLE_LONG);
    else if (line) break;
    lines.pop();
  }
  return { words: lines.join("\n").trim(), next, title, choices };
}
