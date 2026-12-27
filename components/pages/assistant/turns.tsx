import NextLink from "next/link";
import { readAnswer, type Turn } from "hadi-ui";
import { withOrders } from "@/lib/domain/assistant/links";
import type { AskShown } from "@/lib/server/assistant/talks";

/** The questions of a conversation as Hadi's `Assistant` draws them: each one, then what became of it. */
export function turnsOf(asks: readonly AskShown[]): Turn[] {
  return asks.flatMap((a): Turn[] => {
    const said = a.answer;
    return [
      { id: `q${a.id}`, from: "person", text: a.question },
      {
        id: `a${a.id}`, from: "assistant", when: a.at, state: a.state === "working" ? "writing" : a.state,
        ...(a.error && { error: a.error }),
        ...(a.state === "working" && a.doing && { steps: [{ label: a.doing, state: "running" as const }] }),
        ...(said && {
          answer: readAnswer(withOrders(said.text, said.orders)), basis: "From the app's records",
          sources: said.sources.map((s) => ({ label: s.title, ...(s.said && { note: s.said }), ...(s.href && { href: s.href }) })),
          ...(said.buttons.length > 0 && { body: <div className="hd-row new-ask-ways">{said.buttons.map((b) => <NextLink key={b.href + b.label} href={b.href} className="hd-btn"><span dir="auto">{b.label}</span></NextLink>)}</div> }),
        }),
      },
    ];
  });
}
