import JSZip from "jszip";

// Excel's own charts in a file ExcelJS wrote (ADR 0107, #802; Beda 15-12: "real Excel charts"). ExcelJS writes no chart,
// so each one is added to the package after it: its chart part (DrawingML), a drawing per sheet that places it over the
// cells, and their relationships and content types. A chart reads its figures from the cells written beside it, so a
// change in a cell redraws it in Excel. Bar, line, area, bar + line (combo), pie and doughnut, scatter and radar; a funnel
// and a waterfall are bars laid out for it by the writer (#828); the other forms go as their table. Beside the charts,
// the same drawing holds the report's shapes and text boxes (#999), and a sheet's sparklines go in its own extLst.

export type NativeForm = "bar" | "line" | "area" | "combo" | "pie" | "doughnut" | "scatter" | "radar";
export interface NativeSeries {
  /** The column holding the series (letters, e.g. "C") and its name's cell row. */
  col: string;
  nameRow: number;
  /** How it is drawn in a combo (a target is a line). */
  kind: "bar" | "line" | "area";
  color: string; // RRGGBB
  dashed?: boolean;
  /** Drawn as nothing (a waterfall's base under its steps). */
  hidden?: boolean;
  /** No figures written on it (a target over labelled bars). */
  bare?: boolean;
  /** A scatter's x values: their column (the series' own column holds its y). */
  xCol?: string;
}
export interface NativeChart {
  form: NativeForm;
  title: string;
  /** The sheet its cells are on, when that is another one. */
  source?: string;
  /** The categories: their column and first / last row (the values sit on the same rows). */
  catCol: string; from: number; to: number;
  series: NativeSeries[];
  stacked?: boolean | "percent";
  horizontal?: boolean;
  labels?: boolean;
  /** The values' Excel number format (axis and labels); "#,##0" when none. */
  numFmt?: string;
  /** The names' own format when they are days, so that the axis writes the day and not its number. */
  catFmt?: string;
  /** The words on each slice, in order (RRGGBB): only the shares are written then, the names stand in the legend. */
  inks?: string[];
  /** A pie's or doughnut's slice colours, in order (RRGGBB). */
  colors?: string[];
  /** The bars' gap, in % of a bar (70 when none). */
  gap?: number;
  /** Where it sits: its top-left cell (0-based column and row) and its size in cells. */
  at: { col: number; row: number; cols: number; rows: number };
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const unesc = (s: string) => s.replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const ref = (sheet: string, col: string, a: number, b = a) => `'${sheet.replace(/'/g, "''")}'!$${col}$${a}${b === a ? "" : `:$${col}$${b}`}`;

const NS = 'xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const txt = (size: number, bold: boolean, color = "374151") =>
  `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${size}" b="${bold ? 1 : 0}"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill></a:defRPr></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>`;
const fill = (color: string) => `<c:spPr><a:solidFill><a:srgbClr val="${color}"/></a:solidFill></c:spPr>`;
const stroke = (color: string, dashed = false) => `<c:spPr><a:ln w="22225" cap="rnd"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill>${dashed ? '<a:prstDash val="dash"/>' : ""}<a:round/></a:ln></c:spPr>`;
const dLbls = (on: boolean, fmt: string, pos?: string) => on
  ? `<c:dLbls><c:numFmt formatCode="${esc(fmt)}" sourceLinked="0"/><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>${txt(800, true)}${pos ? `<c:dLblPos val="${pos}"/>` : ""}<c:showLegendKey val="0"/><c:showVal val="1"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/></c:dLbls>`
  : "";
const AX_CAT = 500001, AX_VAL = 500002;

function seriesXml(c: NativeChart, sheet: string, s: NativeSeries, i: number): string {
  const head = `<c:idx val="${i}"/><c:order val="${i}"/><c:tx><c:strRef><c:f>${ref(sheet, s.col, s.nameRow)}</c:f></c:strRef></c:tx>`;
  const cats = c.catFmt ? "numRef" : "strRef";
  const data = `<c:cat><c:${cats}><c:f>${ref(sheet, c.catCol, c.from, c.to)}</c:f></c:${cats}></c:cat><c:val><c:numRef><c:f>${ref(sheet, s.col, c.from, c.to)}</c:f></c:numRef></c:val>`;
  const labels = !!c.labels && !s.dashed && !s.hidden && !s.bare;
  if (s.hidden) return `<c:ser>${head}<c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr><c:invertIfNegative val="0"/>${data}</c:ser>`;
  if (s.kind === "bar") return `<c:ser>${head}${fill(s.color)}<c:invertIfNegative val="0"/>${dLbls(labels && (!c.stacked || c.series.some((x) => x.hidden)), c.numFmt ?? "#,##0", c.stacked ? undefined : "outEnd")}${data}</c:ser>`;
  if (s.kind === "area") return `<c:ser>${head}${fill(s.color)}${data}</c:ser>`;
  return `<c:ser>${head}${stroke(s.color, s.dashed)}<c:marker><c:symbol val="${s.dashed ? "none" : "circle"}"/>${s.dashed ? "" : `<c:size val="5"/>${fill(s.color)}`}</c:marker>${dLbls(labels, c.numFmt ?? "#,##0", "t")}${data}<c:smooth val="0"/></c:ser>`;
}

// the names stand at the chart's edge ("low"), not beside the zero line, where a figure below zero is written over them
const axes = (horizontal: boolean, fmt: string, catFmt?: string) =>
  `<c:catAx><c:axId val="${AX_CAT}"/><c:scaling><c:orientation val="${horizontal ? "maxMin" : "minMax"}"/></c:scaling><c:delete val="0"/><c:axPos val="${horizontal ? "l" : "b"}"/><c:numFmt formatCode="${esc(catFmt ?? "General")}" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/><c:spPr><a:ln w="9525"><a:solidFill><a:srgbClr val="9CA3AF"/></a:solidFill></a:ln></c:spPr>${txt(900, false)}<c:crossAx val="${AX_VAL}"/><c:crosses val="autoZero"/><c:auto val="${catFmt ? 0 : 1}"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>`
  + `<c:valAx><c:axId val="${AX_VAL}"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="${horizontal ? "b" : "l"}"/><c:majorGridlines><c:spPr><a:ln w="6350"><a:solidFill><a:srgbClr val="E5E7EB"/></a:solidFill></a:ln></c:spPr></c:majorGridlines><c:numFmt formatCode="${esc(fmt)}" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:spPr><a:ln><a:noFill/></a:ln></c:spPr>${txt(900, false)}<c:crossAx val="${AX_CAT}"/><c:crosses val="${horizontal ? "max" : "autoZero"}"/><c:crossBetween val="between"/></c:valAx>`;

const AX_X = 500003;
/** A value axis (a scatter's two, a radar's one). */
const valAx = (id: number, cross: number, pos: string, fmt: string, grid = true) =>
  `<c:valAx><c:axId val="${id}"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="${pos}"/>${grid ? '<c:majorGridlines><c:spPr><a:ln w="6350"><a:solidFill><a:srgbClr val="E5E7EB"/></a:solidFill></a:ln></c:spPr></c:majorGridlines>' : ""}<c:numFmt formatCode="${esc(fmt)}" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:spPr><a:ln w="9525"><a:solidFill><a:srgbClr val="9CA3AF"/></a:solidFill></a:ln></c:spPr>${txt(900, false)}<c:crossAx val="${cross}"/><c:crosses val="autoZero"/><c:crossBetween val="midCat"/></c:valAx>`;

/** One chart's part. */
export function chartXml(c: NativeChart, on: string): string {
  const sheet = c.source ?? on;
  const grouping = c.stacked === "percent" ? "percentStacked" : c.stacked ? "stacked" : "clustered";
  const fmt = c.numFmt ?? "#,##0";
  let plot: string;
  if (c.form === "scatter") {
    plot = `<c:scatterChart><c:scatterStyle val="lineMarker"/><c:varyColors val="0"/>${c.series.map((s, i) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/><c:tx><c:strRef><c:f>${ref(sheet, s.col, s.nameRow)}</c:f></c:strRef></c:tx><c:spPr><a:ln w="19050"><a:noFill/></a:ln></c:spPr><c:marker><c:symbol val="circle"/><c:size val="7"/>${fill(s.color)}</c:marker>`
      + `<c:xVal><c:numRef><c:f>${ref(sheet, s.xCol ?? c.catCol, c.from, c.to)}</c:f></c:numRef></c:xVal><c:yVal><c:numRef><c:f>${ref(sheet, s.col, c.from, c.to)}</c:f></c:numRef></c:yVal><c:smooth val="0"/></c:ser>`).join("")}`
      + `<c:axId val="${AX_X}"/><c:axId val="${AX_VAL}"/></c:scatterChart>${valAx(AX_X, AX_VAL, "b", fmt, false)}${valAx(AX_VAL, AX_X, "l", fmt)}`;
  } else if (c.form === "radar") {
    plot = `<c:radarChart><c:radarStyle val="marker"/><c:varyColors val="0"/>${c.series.map((s, i) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/><c:tx><c:strRef><c:f>${ref(sheet, s.col, s.nameRow)}</c:f></c:strRef></c:tx>${stroke(s.color, s.dashed)}<c:marker><c:symbol val="circle"/><c:size val="5"/>${fill(s.color)}</c:marker>`
      + `<c:cat><c:strRef><c:f>${ref(sheet, c.catCol, c.from, c.to)}</c:f></c:strRef></c:cat><c:val><c:numRef><c:f>${ref(sheet, s.col, c.from, c.to)}</c:f></c:numRef></c:val></c:ser>`).join("")}`
      + `<c:axId val="${AX_CAT}"/><c:axId val="${AX_VAL}"/></c:radarChart>`
      + `<c:catAx><c:axId val="${AX_CAT}"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:majorGridlines><c:spPr><a:ln w="6350"><a:solidFill><a:srgbClr val="E5E7EB"/></a:solidFill></a:ln></c:spPr></c:majorGridlines><c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>${txt(900, false)}<c:crossAx val="${AX_VAL}"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>`
      + valAx(AX_VAL, AX_CAT, "l", fmt).replace('<c:crossBetween val="midCat"/>', '<c:crossBetween val="between"/>');
  } else if (c.form === "pie" || c.form === "doughnut") {
    const s = c.series[0];
    const pts = (c.colors ?? []).map((col, i) => `<c:dPt><c:idx val="${i}"/><c:bubble3D val="0"/><c:spPr><a:solidFill><a:srgbClr val="${col}"/></a:solidFill><a:ln w="19050"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></a:ln></c:spPr></c:dPt>`).join("");
    // a doughnut takes no place for its words: Excel calls a file that gives one broken
    const words = (ink?: string) => `<c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>${txt(900, true, ink)}${c.form === "doughnut" ? "" : `<c:dLblPos val="${c.inks ? "ctr" : "bestFit"}"/>`}<c:showLegendKey val="0"/><c:showVal val="0"/><c:showCatName val="${c.inks ? 0 : 1}"/><c:showSerName val="0"/><c:showPercent val="1"/><c:showBubbleSize val="0"/>`;
    const tag = c.form === "doughnut" ? "doughnutChart" : "pieChart";
    plot = `<c:${tag}><c:varyColors val="1"/><c:ser><c:idx val="0"/><c:order val="0"/><c:tx><c:strRef><c:f>${ref(sheet, s.col, s.nameRow)}</c:f></c:strRef></c:tx>${pts}`
      + `<c:dLbls>${(c.inks ?? []).map((ink, i) => `<c:dLbl><c:idx val="${i}"/>${words(ink)}</c:dLbl>`).join("")}${words()}<c:showLeaderLines val="1"/></c:dLbls>`
      + `<c:cat><c:strRef><c:f>${ref(sheet, c.catCol, c.from, c.to)}</c:f></c:strRef></c:cat><c:val><c:numRef><c:f>${ref(sheet, s.col, c.from, c.to)}</c:f></c:numRef></c:val></c:ser><c:firstSliceAng val="0"/>${c.form === "doughnut" ? '<c:holeSize val="58"/>' : ""}</c:${tag}>`;
  } else {
    const bars = c.series.map((s, i) => [s, i] as const).filter(([s]) => s.kind === "bar");
    const lines = c.series.map((s, i) => [s, i] as const).filter(([s]) => s.kind === "line");
    const areas = c.series.map((s, i) => [s, i] as const).filter(([s]) => s.kind === "area");
    const ids = `<c:axId val="${AX_CAT}"/><c:axId val="${AX_VAL}"/>`;
    plot = (areas.length ? `<c:areaChart><c:grouping val="${c.stacked === "percent" ? "percentStacked" : c.stacked ? "stacked" : "standard"}"/><c:varyColors val="0"/>${areas.map(([s, i]) => seriesXml(c, sheet, s, i)).join("")}${ids}</c:areaChart>` : "")
      + (bars.length ? `<c:barChart><c:barDir val="${c.horizontal ? "bar" : "col"}"/><c:grouping val="${grouping}"/><c:varyColors val="0"/>${bars.map(([s, i]) => seriesXml(c, sheet, s, i)).join("")}<c:gapWidth val="${c.gap ?? 70}"/>${c.stacked ? '<c:overlap val="100"/>' : '<c:overlap val="-10"/>'}${ids}</c:barChart>` : "")
      + (lines.length ? `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${lines.map(([s, i]) => seriesXml(c, sheet, s, i)).join("")}<c:marker val="1"/>${ids}</c:lineChart>` : "")
      + axes(!!c.horizontal && !lines.length && !areas.length, c.stacked === "percent" ? "0%" : c.numFmt ?? "#,##0", c.catFmt);
  }
  const title = `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1200" b="1"/></a:pPr><a:r><a:rPr lang="en-US" sz="1200" b="1"><a:solidFill><a:srgbClr val="111827"/></a:solidFill></a:rPr><a:t>${esc(c.title)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>`;
  const legend = c.series.filter((x) => !x.hidden).length > 1 || c.form === "pie" || c.form === "doughnut" ? `<c:legend><c:legendPos val="b"/><c:overlay val="0"/>${txt(900, false)}</c:legend>` : "";
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<c:chartSpace ${NS}><c:roundedCorners val="0"/><c:chart>${title}<c:autoTitleDeleted val="0"/><c:plotArea><c:layout/>${plot}</c:plotArea>${legend}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart><c:spPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:ln w="9525"><a:solidFill><a:srgbClr val="E5E7EB"/></a:solidFill></a:ln></c:spPr></c:chartSpace>`;
}

/** A shape over the cells (#999): a DrawingML preset ("textBox" = a rectangle with no outline that holds text). Colours
 *  RRGGBB, null = none. `link` = a cell of the file its click opens ("'Sheet'!A1"). */
export interface NativeShape {
  shape: string;
  at: { col: number; row: number; cols: number; rows: number };
  fill: string | null; line: string | null; lineWidth?: number; shadow?: boolean; rotate?: number;
  text?: string; size?: number; bold?: boolean; italic?: boolean; color?: string; font?: string;
  align?: "left" | "center" | "right"; valign?: "top" | "middle" | "bottom";
  link?: string;
}
/** Excel's sparklines of a sheet (#999): one group per look, each sparkline a row's range ("B5:H5") into a cell ("I5"). */
export interface NativeSparks {
  kind: "line" | "column" | "winloss"; color: string; markers?: boolean;
  lines: { range: string; cell: string }[];
}
/** What a sheet gets drawn on it. */
export interface SheetDrawing { charts?: readonly NativeChart[]; shapes?: readonly NativeShape[]; sparks?: readonly NativeSparks[] }

const anchor = (at: NativeShape["at"], body: string) =>
  `<xdr:twoCellAnchor editAs="oneCell"><xdr:from><xdr:col>${at.col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${at.row}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>${at.col + at.cols}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${at.row + at.rows}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>${body}<xdr:clientData/></xdr:twoCellAnchor>`;
const solid = (c: string | null) => (c ? `<a:solidFill><a:srgbClr val="${c}"/></a:solidFill>` : "<a:noFill/>");

/** One shape (its id in the drawing, its link's relationship id). */
export function shapeXml(s: NativeShape, id: number, linkRel?: string): string {
  const box = s.shape === "textBox", isLine = s.shape === "line";
  const link = linkRel ? `<a:hlinkClick xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="${linkRel}"/>` : "";
  const rot = s.rotate ? ` rot="${Math.round(s.rotate * 60000)}"` : "";
  const ln = s.line ? `<a:ln w="${Math.round((s.lineWidth ?? 1) * 12700)}">${solid(s.line)}</a:ln>` : "<a:ln><a:noFill/></a:ln>";
  const shadow = s.shadow ? '<a:effectLst><a:outerShdw blurRad="50800" dist="25400" dir="5400000" algn="t" rotWithShape="0"><a:srgbClr val="000000"><a:alpha val="25000"/></a:srgbClr></a:outerShdw></a:effectLst>' : "";
  const spPr = `<xdr:spPr><a:xfrm${rot}><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></a:xfrm><a:prstGeom prst="${box ? "rect" : s.shape}"><a:avLst/></a:prstGeom>${isLine ? "" : solid(s.fill)}${ln}${shadow}</xdr:spPr>`;
  const rPr = `<a:rPr lang="en-US" sz="${Math.round((s.size ?? 11) * 100)}" b="${s.bold ? 1 : 0}" i="${s.italic ? 1 : 0}">${solid(s.color ?? "111827")}${s.font ? `<a:latin typeface="${esc(s.font)}"/><a:cs typeface="${esc(s.font)}"/>` : ""}</a:rPr>`;
  const algn = s.align === "left" ? "l" : s.align === "right" ? "r" : "ctr";
  const paras = (s.text ?? "").split("\n").map((t) => `<a:p><a:pPr algn="${algn}"/>${t ? `<a:r>${rPr}<a:t>${esc(t)}</a:t></a:r>` : `<a:endParaRPr lang="en-US" sz="${Math.round((s.size ?? 11) * 100)}"/>`}</a:p>`).join("");
  const txBody = isLine ? "" : `<xdr:txBody><a:bodyPr wrap="square" lIns="72000" tIns="36000" rIns="72000" bIns="36000" rtlCol="0" anchor="${s.valign === "top" ? "t" : s.valign === "bottom" ? "b" : "ctr"}"/><a:lstStyle/>${paras}</xdr:txBody>`;
  if (isLine) return `<xdr:cxnSp macro=""><xdr:nvCxnSpPr><xdr:cNvPr id="${id}" name="Line ${id}"/><xdr:cNvCxnSpPr/></xdr:nvCxnSpPr>${spPr}</xdr:cxnSp>`;
  return `<xdr:sp macro="" textlink=""><xdr:nvSpPr><xdr:cNvPr id="${id}" name="${box ? "TextBox" : "Shape"} ${id}">${link}</xdr:cNvPr><xdr:cNvSpPr${box ? ' txBox="1"' : ""}/></xdr:nvSpPr>${spPr}${txBody}</xdr:sp>`;
}

function drawingXml(charts: readonly NativeChart[], shapes: readonly { s: NativeShape; rel?: string }[]): string {
  const frames = charts.map((c, i) => anchor(c.at, `<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${i + 2}" name="Chart ${i + 1}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm>`
    + `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="rId${i + 1}"/></a:graphicData></a:graphic></xdr:graphicFrame>`)).join("");
  const sps = shapes.map(({ s, rel }, i) => anchor(s.at, shapeXml(s, charts.length + i + 2, rel))).join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${frames}${sps}</xdr:wsDr>`;
}

/** A sheet's sparkline groups as the worksheet's extLst entry (Excel 2010's x14). */
export function sparksXml(sheet: string, groups: readonly NativeSparks[]): string {
  const q = `'${sheet.replace(/'/g, "''")}'`;
  const g = groups.map((x) => `<x14:sparklineGroup${x.kind === "column" ? ' type="column"' : x.kind === "winloss" ? ' type="stacked"' : ""} displayEmptyCellsAs="gap"${x.markers ? ' markers="1"' : ""}>`
    + `<x14:colorSeries rgb="FF${x.color}"/><x14:colorNegative rgb="FFDC2626"/><x14:colorAxis rgb="FF000000"/><x14:colorMarkers rgb="FF${x.color}"/><x14:colorFirst rgb="FF${x.color}"/><x14:colorLast rgb="FF${x.color}"/><x14:colorHigh rgb="FF16A34A"/><x14:colorLow rgb="FFDC2626"/>`
    + `<x14:sparklines>${x.lines.map((l) => `<x14:sparkline><xm:f>${q}!${l.range}</xm:f><xm:sqref>${l.cell}</xm:sqref></x14:sparkline>`).join("")}</x14:sparklines></x14:sparklineGroup>`).join("");
  return `<ext uri="{05C60535-1F16-4fd2-B633-F4F36F0B64E0}" xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main"><x14:sparklineGroups xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main">${g}</x14:sparklineGroups></ext>`;
}

const RELS_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">';
const T_DRAWING = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing";
const T_CHART = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart";
const T_LINK = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink";

/** The file with each sheet's charts, shapes and sparklines added (sheets named as in the workbook). */
export async function addNativeCharts(file: Uint8Array, sheets: ReadonlyMap<string, SheetDrawing | readonly NativeChart[]>): Promise<Uint8Array> {
  const all = [...sheets].map(([name, d]): [string, SheetDrawing] => [name, Array.isArray(d) ? { charts: d as readonly NativeChart[] } : d as SheetDrawing]);
  if (!all.some(([, d]) => d.charts?.length || d.shapes?.length || d.sparks?.length)) return file;
  const zip = await JSZip.loadAsync(file);
  const book = await zip.file("xl/workbook.xml")!.async("string");
  const bookRels = await zip.file("xl/_rels/workbook.xml.rels")!.async("string");
  let types = await zip.file("[Content_Types].xml")!.async("string");
  let chartNo = 0, drawingNo = 0;
  for (const [name, d] of all) {
    const charts = d.charts ?? [], shapes = d.shapes ?? [], sparks = (d.sparks ?? []).filter((x) => x.lines.length);
    if (!charts.length && !shapes.length && !sparks.length) continue;
    // the sheet by its name as the workbook writes it (an apostrophe may come as &apos;)
    const sheet = [...book.matchAll(/<sheet\b[^>]*>/g)].map((m) => m[0]).find((t) => unesc(t.match(/name="([^"]*)"/)?.[1] ?? "") === name);
    const rid = sheet?.match(/r:id="([^"]+)"/)?.[1];
    const target = rid
      ? bookRels.match(new RegExp(`<Relationship[^>]*Id="${rid}"[^>]*Target="([^"]+)"`))?.[1] ?? bookRels.match(new RegExp(`<Relationship[^>]*Target="([^"]+)"[^>]*Id="${rid}"`))?.[1]
      : undefined;
    if (!target) continue;
    const sheetPath = `xl/${target.replace(/^\/?xl\//, "")}`, file = sheetPath.split("/").pop()!;
    let xml = await zip.file(sheetPath)!.async("string");
    if (charts.length || shapes.length) {
      const relsPath = `xl/worksheets/_rels/${file}.rels`;
      drawingNo++;
      // the drawing: its charts (rId1..n), then its shapes' links
      const rels = charts.map((c, i) => {
        chartNo++;
        zip.file(`xl/charts/chart${chartNo}.xml`, chartXml(c, name));
        types = types.replace("</Types>", `<Override PartName="/xl/charts/chart${chartNo}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/></Types>`);
        return `<Relationship Id="rId${i + 1}" Type="${T_CHART}" Target="../charts/chart${chartNo}.xml"/>`;
      });
      const placed = shapes.map((s) => {
        if (!s.link) return { s };
        const rel = `rId${rels.length + 1}`;
        rels.push(`<Relationship Id="${rel}" Type="${T_LINK}" Target="#${esc(s.link)}"/>`);
        return { s, rel };
      });
      zip.file(`xl/drawings/drawing${drawingNo}.xml`, drawingXml(charts, placed));
      zip.file(`xl/drawings/_rels/drawing${drawingNo}.xml.rels`, `${RELS_HEAD}${rels.join("")}</Relationships>`);
      types = types.replace("</Types>", `<Override PartName="/xl/drawings/drawing${drawingNo}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>`);
      // the sheet points at its drawing (its own relationships kept: the hyperlinks)
      const had = zip.file(relsPath) ? await zip.file(relsPath)!.async("string") : `${RELS_HEAD}</Relationships>`;
      const used = new Set([...had.matchAll(/Id="([^"]+)"/g)].map((m) => m[1]));
      let n = 1; while (used.has(`rIdDr${n}`)) n++;
      const drId = `rIdDr${n}`;
      zip.file(relsPath, had.replace("</Relationships>", `<Relationship Id="${drId}" Type="${T_DRAWING}" Target="../drawings/drawing${drawingNo}.xml"/></Relationships>`));
      if (!/xmlns:r=/.test(xml.slice(0, 600))) xml = xml.replace("<worksheet ", '<worksheet xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ');
      // CT_Worksheet order: <drawing> comes before these
      // a bar in the cells has an <extLst> of its own inside its rule: only what follows the rules is the sheet's
      const rules = xml.lastIndexOf("</conditionalFormatting>") + 1;
      const before = ["<legacyDrawing", "<legacyDrawingHF", "<picture", "<oleObjects", "<controls", "<webPublishItems", "<tableParts", "<extLst", "</worksheet>"].map((t) => xml.indexOf(t, rules)).filter((i) => i >= 0);
      const at = Math.min(...before);
      xml = `${xml.slice(0, at)}<drawing r:id="${drId}"/>${xml.slice(at)}`;
    }
    if (sparks.length) {
      // the last element of a worksheet: added to the extLst ExcelJS wrote (data bars), else a new one
      const ext = sparksXml(name, sparks);
      xml = /<\/extLst>\s*<\/worksheet>\s*$/.test(xml) ? xml.replace(/<\/extLst>(?=\s*<\/worksheet>\s*$)/, () => `${ext}</extLst>`) : xml.replace("</worksheet>", `<extLst>${ext}</extLst></worksheet>`);
    }
    zip.file(sheetPath, xml);
  }
  zip.file("[Content_Types].xml", types);
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}
