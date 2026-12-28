import dynamic from "next/dynamic";
import { PageLink } from "@/components/pages/PageLink";
import { Proposal, readAnswer, type AnswerParts, type Turn } from "hadi-ui";
import { WHY_SAID, type AssistantAnswer } from "@/lib/domain/assistant/answer";
import { tableIn } from "@/lib/domain/assistant/drawnTable";
import type { CardShown } from "@/lib/domain/assistant/changes";
import type { RowEdit } from "@/lib/domain/assistant/records";
import { withOrders } from "@/lib/domain/assistant/links";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import type { SinceShown } from "@/lib/server/assistant/since";
import type { AskShown } from "@/lib/server/assistant/talks";
import type { Mend } from "./conversation";
import { PaperCard } from "./PaperRows";

// comes with the first thing handed over, with the photo's and the picture's own parts
const Handed = dynamic(() => import("./Handed"), { ssr: false });
const Papers = dynamic(() => import("./Papers"), { ssr: false });
const Choices = dynamic(() => import("./Choices"), { ssr: false });
const NotedLines = dynamic(() => import("./Noted"), { ssr: false });
const LearnedLines = dynamic(() => import("./Noted").then((m) => m.LearnedLines), { ssr: false });
const AnswerTable = dynamic(() => import("./Drawn").then((m) => m.AnswerTable), { ssr: false });
const AnswerLook = dynamic(() => import("./Drawn").then((m) => m.AnswerLook), { ssr: false });

/** What the panel asks for by itself: the rest of an answer, and a photo sent without a word. */
export const MORE = "تفاصيل أكتر", READ = "اقرا الورقة دي وجهّزها للتسجيل";

/** Words of the person's stand the way their letters run, also on a card of the app in English. */
const inOwnWay = (c: CardShown["changes"][number]) => ({ field: c.field, ...(c.before !== undefined && { before: <bdi>{c.before}</bdi> }), after: <span dir="auto">{c.after}</span> });

/** The parts of an answer, with a link on each order. The parts are read first: a head with a link in it is none. Its table
 *  and the thing it is about are drawn by the app (#1328). */
function partsOf(said: AssistantAnswer, bare: boolean): AnswerParts {
  const { orders = [], boms = [], look } = said, linked = withOrders(orders, boms, !bare);
  const { rest, table } = tableIn(said.text ?? "", orders, boms), of = readAnswer(rest);
  return {
    ...of, says: linked(of.says),
    ...((table || look) && { shows: [...(table ? [<AnswerTable key="table" of={table} boms={boms} bare={bare} />] : []), ...(look ? [<AnswerLook key="look" ask={look} />] : [])] }),
    ...(of.figures && { figures: of.figures.map((f) => ({ ...f, ...(f.note && { note: linked(f.note) }) })) }),
    ...(of.why && { why: of.why.map((w) => ({ ...w, text: linked(w.text) })) }),
    ...(of.step && { step: { ...of.step, text: linked(of.step.text) } }),
  };
}

/** The words the empty panel opens on: what moved since the person asked last, each figure with the page it stands on. The
 *  app counted it; no model wrote it. */
export const SINCE = "since";
export function sinceTurn(s: SinceShown, bare = false): Turn {
  // an English day among Arabic words is held together, or its parts change places
  const day = (d: string) => `\u2066${formatDayShort(d)}\u2069`, figures: [string, number][] = [["اشتغلنا عليه", s.worked], ["خلص", s.finished], ["واقف، مفيش ورق عليه آخر يومين", s.stopped], ["متأخر", s.late], ["لسه ما اتأخرش وهيتأخر", s.willBeLate]];
  return {
    id: SINCE, from: "assistant", state: "done",
    answer: { says: `${s.asked ? "من آخر مرة سألتني، " : ""}${s.from === s.to ? `الأوردرات يوم ${day(s.to)}` : `الأوردرات من ${day(s.from)} لحد ${day(s.to)}`}`, figures: figures.map(([label, n]) => ({ label, value: formatFigure(n) })) },
    body: !bare && <div className="hd-row new-ask-ways">{[["Working now", "/orders?view=now"], ["Finished", "/orders?view=finished"], ["Orders to push", "/orders"]].map(([label, href]) => <PageLink key={href} href={href} className="hd-btn">{label}</PageLink>)}</div>,
  };
}

/** The questions of a conversation as Hadi's `Assistant` draws them: each one, then what became of it. `bare`: on a phone,
 *  where nothing opens a page (#1375), so an answer has no link and no button to one. */
export function turnsOf(asks: readonly AskShown[], onCard: (card: CardShown, save: boolean) => void, onMend: (card: CardShown, edit: RowEdit | null, yes?: boolean) => Promise<Mend>, bare = false, /** The press on a choice it asked for (#1384); none while the box is closed. */ onChoose?: (words: string) => void): Turn[] {
  return asks.flatMap((a, at): Turn[] => {
    // an answer kept from an earlier release may miss a part that is new
    const said = a.answer, cards = a.cards ?? [], papers = cards.flatMap((c) => (c.paper ? [{ ...c, paper: c.paper }] : [])), many = papers.length > 1, learned = papers.flatMap((c) => c.learned ?? []), sources = said?.sources ?? [], buttons = bare ? [] : said?.buttons ?? [], given = said?.given ?? [], noted = said?.noted ?? [], choices = said?.choices ?? [], after = asks[at + 1];
    return [
      { id: `q${a.id}`, from: "person", text: a.question, ...(a.files?.length && { files: a.files }) },
      {
        id: `a${a.id}`, from: "assistant", when: a.at, state: a.state === "working" ? "writing" : a.state,
        ...(a.error && { error: <span dir="auto" className="new-ask-fault">{a.error}</span> }),
        ...(a.state === "working" && a.doing && { steps: [{ label: a.doing, state: "running" as const }] }),
        ...(said && {
          answer: partsOf(said, bare),
          ...(sources.length > 0 && { basis: "From the app's records" }),
          sources: sources.map((s) => ({ label: s.title, ...(s.said && { note: s.said }), ...(s.href && !bare && { href: s.href }) })),
          ...((buttons.length + cards.length + given.length + choices.length + noted.length > 0 || said.own) && { body: <>
            {said.own && <p className="new-own-why" lang="ar" dir="rtl">الإجابة دي من التطبيق نفسه. {WHY_SAID[said.own]}</p>}
            {many && <Papers cards={papers} onCard={onCard} onMend={onMend} />}
            {cards.map((c) => c.paper ? many ? null : <PaperCard key={c.id} card={c} paper={c.paper} onCard={onCard} onMend={onMend} /> : <div key={c.id} className={c.state === "failed" ? "new-card-over" : undefined}><Proposal title={c.title} changes={c.changes.map(inOwnWay)} state={c.state} applyLabel={c.save} onApply={() => onCard(c, true)} onDiscard={() => onCard(c, false)} result={c.error || undefined} /></div>)}
            {learned.length > 0 && <LearnedLines of={learned} />}
            {choices.length > 0 && <Choices asks={said.text} choices={choices} said={after?.question} onChoose={after ? undefined : onChoose} />}
            {given.length > 0 && <Handed given={given} papers={papers.map((c) => `${c.id}${c.state}`).join()} bare={bare} />}
            {buttons.length > 0 && <div className="hd-row new-ask-ways">{buttons.map((b) => <PageLink key={b.href + b.label} href={b.href} className="hd-btn"><span dir="auto">{b.label}</span></PageLink>)}</div>}
            {noted.length > 0 && <NotedLines ask={a.id} noted={noted} last={!after} />}
          </> }),
        }),
      },
    ];
  });
}
