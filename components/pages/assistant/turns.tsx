import NextLink from "next/link";
import { Proposal, readAnswer, type AnswerParts, type Turn } from "hadi-ui";
import type { CardShown } from "@/lib/domain/assistant/changes";
import { withOrders } from "@/lib/domain/assistant/links";
import type { AskShown } from "@/lib/server/assistant/talks";

/** The parts of an answer, with a link on each order. The parts are read first: a head with a link in it is none. */
function partsOf(text: string, orders: readonly string[]): AnswerParts {
  const linked = withOrders(orders), of = readAnswer(text);
  return {
    ...of, says: linked(of.says),
    ...(of.figures && { figures: of.figures.map((f) => ({ ...f, ...(f.note && { note: linked(f.note) }) })) }),
    ...(of.why && { why: of.why.map((w) => ({ ...w, text: linked(w.text) })) }),
    ...(of.step && { step: { ...of.step, text: linked(of.step.text) } }),
  };
}

/** The questions of a conversation as Hadi's `Assistant` draws them: each one, then what became of it. */
export function turnsOf(asks: readonly AskShown[], onCard: (card: CardShown, save: boolean) => void): Turn[] {
  return asks.flatMap((a): Turn[] => {
    // an answer kept from an earlier release may miss a part that is new
    const said = a.answer, cards = a.cards ?? [], sources = said?.sources ?? [], buttons = said?.buttons ?? [];
    return [
      { id: `q${a.id}`, from: "person", text: a.question },
      {
        id: `a${a.id}`, from: "assistant", when: a.at, state: a.state === "working" ? "writing" : a.state,
        ...(a.error && { error: a.error }),
        ...(a.state === "working" && a.doing && { steps: [{ label: a.doing, state: "running" as const }] }),
        ...(said && {
          answer: partsOf(said.text ?? "", said.orders ?? []),
          ...(sources.length > 0 && { basis: "From the app's records" }),
          sources: sources.map((s) => ({ label: s.title, ...(s.said && { note: s.said }), ...(s.href && { href: s.href }) })),
          ...(buttons.length + cards.length > 0 && { body: <>
            {cards.map((c) => <div key={c.id} className={c.state === "failed" ? "new-card-over" : undefined}><Proposal title={c.title} changes={c.changes} state={c.state} applyLabel={c.save} onApply={() => onCard(c, true)} onDiscard={() => onCard(c, false)} result={c.error || undefined} /></div>)}
            {buttons.length > 0 && <div className="hd-row new-ask-ways">{buttons.map((b) => <NextLink key={b.href + b.label} href={b.href} className="hd-btn"><span dir="auto">{b.label}</span></NextLink>)}</div>}
          </> }),
        }),
      },
    ];
  });
}
