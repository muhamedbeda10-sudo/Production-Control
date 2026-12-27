import NextLink from "next/link";
import { Proposal, readAnswer, type AnswerParts, type Turn } from "hadi-ui";
import type { CardShown } from "@/lib/domain/assistant/changes";
import type { RowEdit } from "@/lib/domain/assistant/records";
import { withOrders } from "@/lib/domain/assistant/links";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import type { SinceShown } from "@/lib/server/assistant/since";
import type { AskShown } from "@/lib/server/assistant/talks";
import type { Mend } from "./conversation";
import { PaperCard } from "./PaperRows";

/** The parts of an answer, with a link on each order. The parts are read first: a head with a link in it is none. */
function partsOf(text: string, orders: readonly string[], boms?: readonly string[]): AnswerParts {
  const linked = withOrders(orders, boms), of = readAnswer(text);
  return {
    ...of, says: linked(of.says),
    ...(of.figures && { figures: of.figures.map((f) => ({ ...f, ...(f.note && { note: linked(f.note) }) })) }),
    ...(of.why && { why: of.why.map((w) => ({ ...w, text: linked(w.text) })) }),
    ...(of.step && { step: { ...of.step, text: linked(of.step.text) } }),
  };
}

/** The words the empty panel opens on: what moved since the person asked last, each figure with the page it stands on. The
 *  app counted it; no model wrote it. */
export const SINCE = "since";
export function sinceTurn(s: SinceShown): Turn {
  // an English day among Arabic words is held together, or its parts change places
  const day = (d: string) => `\u2066${formatDayShort(d)}\u2069`, figures: [string, number][] = [["اشتغلنا عليه", s.worked], ["خلص", s.finished], ["واقف، مفيش ورق عليه آخر يومين", s.stopped], ["متأخر", s.late], ["لسه ما اتأخرش وهيتأخر", s.willBeLate]];
  return {
    id: SINCE, from: "assistant", state: "done",
    answer: { says: `${s.asked ? "من آخر مرة سألتني، " : ""}${s.from === s.to ? `الأوردرات يوم ${day(s.to)}` : `الأوردرات من ${day(s.from)} لحد ${day(s.to)}`}`, figures: figures.map(([label, n]) => ({ label, value: formatFigure(n) })) },
    body: <div className="hd-row new-ask-ways">{[["Working now", "/orders?view=now"], ["Finished", "/orders?view=finished"], ["Orders to push", "/orders"]].map(([label, href]) => <NextLink key={href} href={href} className="hd-btn">{label}</NextLink>)}</div>,
  };
}

/** The questions of a conversation as Hadi's `Assistant` draws them: each one, then what became of it. */
export function turnsOf(asks: readonly AskShown[], onCard: (card: CardShown, save: boolean) => void, onMend: (card: CardShown, edit: RowEdit | null, yes?: boolean) => Promise<Mend>): Turn[] {
  return asks.flatMap((a): Turn[] => {
    // an answer kept from an earlier release may miss a part that is new
    const said = a.answer, cards = a.cards ?? [], sources = said?.sources ?? [], buttons = said?.buttons ?? [];
    return [
      { id: `q${a.id}`, from: "person", text: a.question, ...(a.files?.length && { files: a.files }) },
      {
        id: `a${a.id}`, from: "assistant", when: a.at, state: a.state === "working" ? "writing" : a.state,
        ...(a.error && { error: a.error }),
        ...(a.state === "working" && a.doing && { steps: [{ label: a.doing, state: "running" as const }] }),
        ...(said && {
          answer: partsOf(said.text ?? "", said.orders ?? [], said.boms),
          ...(sources.length > 0 && { basis: "From the app's records" }),
          sources: sources.map((s) => ({ label: s.title, ...(s.said && { note: s.said }), ...(s.href && { href: s.href }) })),
          ...(buttons.length + cards.length > 0 && { body: <>
            {cards.map((c) => c.paper ? <PaperCard key={c.id} card={c} paper={c.paper} onCard={onCard} onMend={onMend} /> : <div key={c.id} className={c.state === "failed" ? "new-card-over" : undefined}><Proposal title={c.title} changes={c.changes} state={c.state} applyLabel={c.save} onApply={() => onCard(c, true)} onDiscard={() => onCard(c, false)} result={c.error || undefined} /></div>)}
            {buttons.length > 0 && <div className="hd-row new-ask-ways">{buttons.map((b) => <NextLink key={b.href + b.label} href={b.href} className="hd-btn"><span dir="auto">{b.label}</span></NextLink>)}</div>}
          </> }),
        }),
      },
    ];
  });
}
