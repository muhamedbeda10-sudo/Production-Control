// The model's last words taken apart (ADR 0142): the answer itself, the questions that may come next and the talk's
// title, each on a line of its own behind the answer.

import { cutTo } from "./words";

export interface Reply { words: string; next: string[]; title: string }

const NEXT = /^\**next\**:\**\s*(.*)$/i, TITLE = /^\**title\**:\**\s*(.*)$/i;
const NEXT_MOST = 3, LONG = 160, TITLE_LONG = 80;

export function takenApart(said: string): Reply {
  const lines = said.trim().split("\n");
  let next: string[] = [], title = "";
  while (lines.length) {
    const line = lines[lines.length - 1].trim();
    const n = NEXT.exec(line), t = TITLE.exec(line);
    if (n) next = n[1].split("|").map((x) => x.trim()).filter((x) => x && x.length <= LONG).slice(0, NEXT_MOST);
    else if (t) title = cutTo(t[1].trim(), TITLE_LONG);
    else if (line) break;
    lines.pop();
  }
  return { words: lines.join("\n").trim(), next, title };
}
