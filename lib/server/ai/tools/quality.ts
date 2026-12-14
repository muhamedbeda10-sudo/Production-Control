import "server-only";
import { dataQuality } from "@/lib/server/dataQuality";
import { guarded, json } from "./result";
import type { ReadTool } from "./types";

// Data quality (brief phase 4), as the Log › Data quality page shows it (lib/tracking/dataQuality.ts).

const MAX_ISSUES = 80;

export const getDataQuality: ReadTool<{ source?: string; severity?: string }> = {
  kind: "read", name: "get_data_quality", title: "Checking the records' quality", cacheable: true, access: "log.read",
  description:
    "What needs correcting in the records, as Log › Data quality shows it: each source's health (Production papers (with the papers that look copied or carry an unreadable Parts #), Attendance, Off route (a row on a stage or machine its part's route in Planning library › Routing does not have), Stage order, Orders (closed below plan, above plan, no stage detail), Allocation, MTR, Parts maps, Reconciliation (with each line's Plan Tracker / Dashboard / Trace totals); Healthy / Requires review / Critical / Stale / Missing / Not applicable / Unable to evaluate; material cost, scrap, machine receipt of plans and ERP closing dates are not recorded: not applicable), the issues (the parts maps' findings are counted on their source only: read them with check_bom_parts, listed on Admin › Planning library › Gaps; stable id, severity critical / review / info, source, line, MO, model, stage, qty and unit, day, what, the fix and the page that makes it), critical first, and the engine's consistency checks. Filter by source or severity. Use it to tell the person what to correct first.",
  schema: { type: "object", additionalProperties: false, properties: {
    source: { type: "string", maxLength: 40, description: "One source, as the overview names it." },
    severity: { type: "string", enum: ["critical", "review", "info"], description: "One severity." },
  } },
  parse: (raw) => ({ source: typeof raw.source === "string" ? raw.source : undefined, severity: typeof raw.severity === "string" ? raw.severity : undefined }),
  run: guarded(async (i, ctx) => {
    const dq = await dataQuality(ctx.now);
    if (!dq) return { ok: true, text: "No production is recorded in the app yet." };
    const issues = dq.issues.filter((x) => (!i.source || x.source === i.source) && (!i.severity || x.severity === i.severity));
    return json(
      { asOf: dq.asOf, sources: dq.sources, found: issues.length, issues: issues.slice(0, MAX_ISSUES), ...(issues.length > MAX_ISSUES ? { more: issues.length - MAX_ISSUES } : {}), reconciliation: dq.reconciliation.filter((c) => !c.ok) },
      [{ label: "Data quality", href: "/log/quality" }],
    );
  }, "read the records' quality"),
};

export const QUALITY_TOOLS = [getDataQuality] as const;
