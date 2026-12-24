import "server-only";
import { acceptFindings, dataQuality, putBackFindings } from "@/lib/server/dataQuality";
import { FIGURE_SCREENS } from "@/lib/server/refresh";
import { acceptFindingsSchema, putBackFindingsSchema } from "@/lib/schemas/log";
import { proposeTool } from "../actions";
import { guarded, json } from "./result";
import type { ActionDef, ReadTool } from "./types";

// Data quality (brief phase 4), as the Data checks page (Report) shows it (lib/tracking/dataQuality.ts).

const MAX_ISSUES = 80;

export const getDataQuality: ReadTool<{ source?: string; severity?: string; accepted?: boolean }> = {
  kind: "read", name: "get_data_quality", title: "Checking the records' quality", cacheable: true, access: "log.read",
  description:
    "What needs correcting in the records, as the Data checks (Report) shows it: each source's health (Production papers (with the papers that look copied or carry an unreadable Parts #), Attendance, Off route (a row on a stage or machine its part's route in Setup › Factory settings › Routing does not have), Orders (closed below plan, above plan, no stage detail), Allocation, MTR, Parts maps, Reconciliation (with each line's Orders page, Today and one order's totals); Healthy / Requires review / Critical / Stale / Missing / Not applicable / Unable to evaluate; material cost, scrap, machine receipt of plans and ERP closing dates are not recorded: not applicable), the issues (the parts maps' findings are counted on their source only: read them with check_bom_parts, listed on Setup › Gaps; stable id, severity critical / review / info, source, line, MO, model, stage, qty and unit, day, what, the fix and the page that makes it), critical first, and the engine's consistency checks. Filter by source or severity. Use it to tell the person what to correct first.",
  schema: { type: "object", additionalProperties: false, properties: {
    accepted: { type: "boolean", description: "true = the findings accepted as they are (with their reason) in place of the ones to correct." },
    source: { type: "string", maxLength: 40, description: "One source, as the overview names it." },
    severity: { type: "string", enum: ["critical", "review", "info"], description: "One severity." },
  } },
  parse: (raw) => ({ source: typeof raw.source === "string" ? raw.source : undefined, severity: typeof raw.severity === "string" ? raw.severity : undefined, accepted: raw.accepted === true }),
  run: guarded(async (i, ctx) => {
    const dq = await dataQuality(ctx.now);
    if (!dq) return { ok: true, text: "No production is recorded in the app yet." };
    const issues = (i.accepted ? dq.accepted : dq.issues).filter((x) => (!i.source || x.source === i.source) && (!i.severity || x.severity === i.severity));
    return json(
      { asOf: dq.asOf, sources: dq.sources, found: issues.length, issues: issues.slice(0, MAX_ISSUES), ...(issues.length > MAX_ISSUES ? { more: issues.length - MAX_ISSUES } : {}), accepted: dq.accepted.length, reconciliation: dq.reconciliation.filter((c) => !c.ok) },
      [{ label: "Data quality", href: "/reports/checks" }],
    );
  }, "read the records' quality"),
};

const MARKS = { type: "array", minItems: 1, maxItems: 500, items: { type: "string", maxLength: 1000 }, description: "The findings' `mark`, as get_data_quality gives them." } as const;

/** Accepts findings as they are, or puts accepted ones back, as the screen's menu does (#1254). */
const acceptCard: ActionDef<{ marks: string[]; reason?: string; put_back?: boolean }> = {
  name: "propose_quality_accept", title: "Accept data quality findings", access: "quality.accept", screens: FIGURE_SCREENS,
  description: "PROPOSE accepting Data quality findings that will not be fixed (old records), with one short reason: they leave the list and its counts until more of the same are found; a critical finding is corrected, never accepted. put_back = true puts accepted findings back on the list (no reason). Name them by `mark` (get_data_quality; accepted: true lists the accepted). It changes nothing by itself: it shows the person an approval card; saved only when they tap Approve.",
  schema: { type: "object", additionalProperties: false, required: ["marks"], properties: { marks: MARKS, reason: { type: "string", maxLength: 300, description: "Why they stay as they are." }, put_back: { type: "boolean" } } },
  parse: (raw) => {
    const back = raw.put_back === true, r = (back ? putBackFindingsSchema : acceptFindingsSchema).safeParse(raw);
    return r.success ? { ...r.data, ...(back ? { put_back: true } : {}) } : r.error.issues[0]?.message ?? "Check the findings.";
  },
  async prepare(i, ctx) {
    const dq = await dataQuality(ctx.now), asked = new Set(i.marks);
    const hit = (i.put_back ? dq?.accepted : dq?.issues)?.filter((x) => asked.has(x.mark)) ?? [];
    if (new Set(hit.map((x) => x.mark)).size !== asked.size) return `Some of these findings are not ${i.put_back ? "accepted" : "on the list"} now: read get_data_quality again.`;
    if (!i.put_back && hit.some((x) => x.severity === "critical")) return "A critical finding is corrected, never accepted.";
    return {
      title: `${i.put_back ? "Put back" : "Accept"} ${hit.length} data quality finding${hit.length === 1 ? "" : "s"}`,
      summary: i.put_back ? "Back on the Data checks (Report), to be corrected." : `Off the Data checks (Report) until more of the same are found: ${i.reason}`,
      changes: hit.slice(0, 20).map((x) => ({ label: x.source, before: x.what, after: i.put_back ? "on the list" : "accepted" })),
      risk: "low",
      snapshot: {},
    };
  },
  async execute(i, by) {
    if (i.put_back) await putBackFindings(i.marks); else await acceptFindings(i.marks, i.reason ?? "", by.name ?? by.email ?? null);
    return `${i.put_back ? "Put back" : "Accepted"} by ${by.name} through the API.`;
  },
};

export const QUALITY_TOOLS = [getDataQuality, proposeTool(acceptCard)] as const;
