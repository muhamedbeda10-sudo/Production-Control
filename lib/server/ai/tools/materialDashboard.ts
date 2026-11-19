import "server-only";
import { getMaterialDashboard } from "@/lib/server/fabAnalytics";
import { kgToT, materialQuery, materialRequestOf } from "@/lib/domain/materialDashboard";
import { MATERIAL_LINE, hrefWithLine } from "@/lib/domain/lines";
import type { ReadTool } from "./types";

// The Material dashboard (Dashboards → Material) for the assistant: the same
// loader, the same request reading and the same figures as the page, so the
// two cannot disagree — with what each figure covers beside it.

/** The dashboard's scope as the assistant gives it — the page's own choices. */
export interface MaterialScopeInput {
  materialName?: string;
  thicknessMm?: number;
  sheetSize?: string;
  part?: string;
  mo?: string;
  soi?: string;
}
type Input = MaterialScopeInput;

const r2 = (n: number | null) => (n === null ? null : Math.round(n * 100) / 100);
const t = kgToT;

/** The scope's inputs, for this tool and make_excel's material_dashboard sheet alike. */
export const MATERIAL_SCOPE_PROPERTIES = {
  materialName: { type: "string", minLength: 1, maxLength: 80, description: "One material, as the sheet writes it (HR Sheet, Galvanized steel …)." },
  thicknessMm: { type: "number", minimum: 0.1, maximum: 200, description: "One thickness, in mm." },
  sheetSize: { type: "string", minLength: 1, maxLength: 40, description: "One sheet size, as the sheet writes it (1220*2440 …)." },
  part: { type: "string", minLength: 1, maxLength: 80, description: "One part: its code (FB-022) or name (TANK)." },
  mo: { type: "string", minLength: 1, maxLength: 80, description: "One MO." },
  soi: { type: "string", minLength: 1, maxLength: 80, description: "One SOI." },
} as const;

/** The request a scope asks for — the page's own rules (materialRequestOf). */
export const materialScopeRequest = (i: MaterialScopeInput) => materialRequestOf({
  filters: { material: i.materialName, thicknessMm: i.thicknessMm, sheetSize: i.sheetSize, part: i.part, mo: i.mo, soi: i.soi },
});

export const getMaterialDashboardTool: ReadTool<Input> = {
  kind: "read",
  name: "get_material_dashboard",
  title: "Reading the material dashboard",
  description:
    "The Material dashboard (Dashboards → Material) — the transformers' only; the LV panels consume as their BOM says and keep no material sheet: what the BOM needs (units × BOM sheets per unit), what the nesting took (actual nesting, compared with the BOM on the SAME nested lines), the weighted utilization and the estimated scrap on the nested tonnes whose utilization is known — the current sheet (Now). " +
    `Every figure comes with its coverage: lines with a known weight (the sheet's own, else size × thickness × density) and utilization, and the sheet copies read (the living sheet, else the newest month that carries the MO — never both). Never present a partial figure as the plant's whole, nor an unknown as zero or 100%. ` +
    `Filters: materialName, thicknessMm, sheetSize, part (code or name), mo, soi. The detail rows are every line of the sheet.`,
  schema: {
    type: "object",
    additionalProperties: false,
    properties: {
      ...MATERIAL_SCOPE_PROPERTIES,
    },
  },
  // the dashboard's own screen
  tabs: ["analytics"],
  cacheable: true,
  parse(raw) {
    return raw as Input;
  },
  status: () => "Reading the material dashboard",
  async run(i) {
    const line = MATERIAL_LINE;
    const req = materialScopeRequest(i);
    const a = await getMaterialDashboard(req, line, { maxRows: 25 });
    const n = a.nesting, sm = a.summary;
    const q = materialQuery(req, {});
    return {
      ok: true,
      text: JSON.stringify({
        line,
        filters: req.filters,
        nestingNow: {
          bomPlanned: { tonnes: t(n.planned.kg), sheets: n.planned.sheets, sheetsOfUnknownWeight: n.planned.unknownWeightSheets, lines: n.planned.lines, mos: n.planned.mos },
          nested: { tonnes: t(n.nested.kg), sheets: n.nested.sheets, sheetsOfUnknownWeight: n.nested.unknownWeightSheets, lines: n.nested.lines, ofLines: n.planned.lines, mos: n.nested.mos },
          varianceOnNestedLines: { tonnes: t(n.variance.kg), sheets: n.variance.sheets, bomTonnesOfThoseLines: t(n.variance.bomKg), lines: n.variance.lines, note: "Nested − BOM on the same lines only; >0 = the nesting took more." },
          weightedUtilization: r2(n.utilization),
          utilizationCoverage: { knownTonnes: t(n.utilizationKg), ofNestedTonnes: t(n.nested.kg), share: r2(sm.utilKnown) },
          scrapOnKnownCoverage: { tonnes: t(n.scrapKg), netTonnes: t(n.netKg), tonnesWithUnknownUtilization: t(n.unknownUtilKg) },
        },
        dataCoverage: { ...a.coverage, shares: { linesWeighed: r2(sm.weightKnown), nestedTonnesWithUtilization: r2(sm.utilKnown) }, partial: sm.partial },
        sheetVersions: a.versions,
        actions: a.actions.map((x) => `${x.tone}: ${x.text}`),
        breakdownByThickness: a.breakdown.map((b) => ({ key: b.key, bomT: t(b.bom.kg), nestedT: t(b.nested.kg) })),
        actualVsBomByPart: a.parts.slice(0, 15),
        mostOverTheBom: a.overruns,
        detail: { rows: a.rows, rowsTotal: a.rowsTotal, totals: a.totals, note: "Totals count each MO once. Ask make_excel (material_dashboard) for every row." },
        updated: { sheet: a.sheetUpdatedISO },
      }),
      links: [{ label: "Material dashboard", href: hrefWithLine(`/dashboards/material${q ? `?${q}` : ""}`, line) }],
    };
  },
};

export const MATERIAL_DASHBOARD_TOOLS = [getMaterialDashboardTool] as const;
