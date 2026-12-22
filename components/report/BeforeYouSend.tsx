import Link from "next/link";
import { CircleCheck, OctagonAlert, TriangleAlert } from "lucide-react";
import { formatDayShort } from "@/lib/domain/format";
import { dayReadiness } from "@/lib/server/dayReadiness";
import type { ReadinessItem } from "@/lib/tracking/reportReadiness";
import type { ReportArgs } from "@/lib/server/reports/view";

const SHOWN = 5;

function Check({ i }: { i: ReadinessItem }) {
  const blocks = i.level === "blocked", Icon = blocks ? OctagonAlert : TriangleAlert;
  return (
    <li className="fl-check">
      <Icon size={16} className={blocks ? "fl-late" : "fl-warn"} aria-label={blocks ? "Blocks the report" : "Warning"} />
      <span title={i.what}><b>{i.say?.title ?? i.source}</b><span className="fl-muted">{i.say?.detail ?? i.what}</span>{i.href && <Link className="fl-link" href={i.href}>{i.say?.go ?? "See it"}</Link>}</span>
    </li>
  );
}

/** What to look at before the day's report goes out (lib/tracking/reportReadiness.ts), each check with its way to be put
 *  right. Never a step before the export: only a check that blocks says the figures would be wrong. */
export async function BeforeYouSend({ args }: { args: Pick<ReportArgs, "day" | "shift"> }) {
  const read = await dayReadiness(args.day, args.shift, new Date()).catch((e) => { console.error("Before you send it", e); return null; });
  if (!read) return <section className="fl-section"><h2 className="fl-side-title">Before you send it</h2><p className="fl-muted" role="status">The checks could not be read. Refresh the page in a minute.</p></section>;
  const { items } = read;
  const blocks = items.filter((i) => i.level === "blocked").length, warns = items.length - blocks;
  const rest = items.slice(SHOWN);
  return (
    <section className="fl-section">
      <h2 className="fl-side-title">Before you send it</h2>
      <p className="fl-muted">{items.length === 0 ? `Nothing to put right on ${formatDayShort(args.day)}` : `${warns} warning${warns === 1 ? "" : "s"}, ${blocks ? `${blocks} block${blocks === 1 ? "s" : ""} it` : "nothing blocks"}`}</p>
      <ul className="fl-checks">
        {items.length === 0 && <li className="fl-check"><CircleCheck size={16} className="fl-made" aria-hidden /><b>Ready to send</b></li>}
        {items.slice(0, SHOWN).map((i, n) => <Check key={n} i={i} />)}
      </ul>
      {rest.length > 0 && <details className="fl-more"><summary className="fl-link">Show {rest.length} more</summary><ul className="fl-checks">{rest.map((i, n) => <Check key={n} i={i} />)}</ul></details>}
      <Link className="fl-link" href="/reports/checks">Every data check, all days</Link>
    </section>
  );
}
