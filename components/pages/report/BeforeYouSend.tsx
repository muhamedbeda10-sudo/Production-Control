import { cache } from "react";
import { Fold, Link, Section, Status } from "@/components/pages/kit";
import { formatDayShort } from "@/lib/domain/format";
import { TellStory } from "@/components/pages/helpers";
import { dayReadiness } from "@/lib/server/dayReadiness";
import { reportStory } from "@/lib/tracking/pageStories";
import type { ReadinessItem } from "@/lib/tracking/reportReadiness";

const SHOWN = 5;
type Shift = "full" | "day" | "night";
const checksOf = cache((day: string, shift: Shift) => dayReadiness(day, shift, new Date()).catch((e) => { console.error("Before you send it", e); return null; }));

const Check = ({ i }: { i: ReadinessItem }) => (
  <li title={i.what}>
    <Status tone={i.level === "blocked" ? "danger" : "warning"}><b>{i.say?.title ?? i.source}</b></Status>
    <span className="hd-muted">{i.say?.detail ?? i.what}</span>
    {i.href && <Link href={i.href}>{i.say?.go ?? "See it"}</Link>}
  </li>
);

/** What to look at before the day's report goes out (lib/tracking/reportReadiness.ts), each check with its way to be put
 *  right. Never a step before the export: only a check that blocks says the figures would be wrong. */
export async function BeforeYouSend({ day, shift }: { day: string; shift: Shift }) {
  const read = await checksOf(day, shift);
  const all = <Link href={"/reports/checks"}>Every data check, all days</Link>;
  if (!read) return <Section title="Before you send it"><Status tone="warning">The checks could not be read. Refresh the page in a minute.</Status>{all}</Section>;
  const { items } = read, blocks = items.filter((i) => i.level === "blocked").length, warns = items.length - blocks, rest = items.slice(SHOWN);
  const says = items.length ? `${warns} warning${warns === 1 ? "" : "s"}, ${blocks ? `${blocks} block${blocks === 1 ? "s" : ""} it` : "nothing blocks"}` : `Nothing to put right on ${formatDayShort(day)}`;
  return (
    <Section title="Before you send it" note={says}>
      <TellStory page="report" story={reportStory(items, formatDayShort(day))} />
      {items.length ? <ul>{items.slice(0, SHOWN).map((i, n) => <Check key={n} i={i} />)}</ul> : <Status tone="success">Ready to send</Status>}
      {rest.length > 0 && <Fold title={`${rest.length} more`}><ul>{rest.map((i, n) => <Check key={n} i={i} />)}</ul></Fold>}
      {all}
    </Section>
  );
}
