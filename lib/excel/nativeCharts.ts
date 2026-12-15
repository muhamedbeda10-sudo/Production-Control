import JSZip from "jszip";

// Excel's own charts in a file ExcelJS wrote (ADR 0107, #802; Beda 15-12: "real Excel charts"). ExcelJS writes no chart,
// so each one is added to the package after it: its chart part (DrawingML), a drawing per sheet that places it over the
// cells, and their relationships and content types. A chart reads its figures from the cells written beside it, so a
// change in a cell redraws it in Excel. Bar, line, area, bar + line (combo), pie and doughnut, scatter and radar; a funnel
// and a waterfall are bars laid out for it by the writer (#828); the other forms go as their table.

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
  /** A scatter's x values: their column (the series' own column holds its y). */
  xCol?: string;
}
export interface NativeChart {
  form: NativeForm;
  title: string;
  /** The categories: their column and first / last row (the values sit on the same rows). */
  catCol: string; from: number; to: number;
  series: NativeSeries[];
  stacked?: boolean | "percent";
  horizontal?: boolean;
  labels?: boolean;
  /** The values' Excel number format (axis and labels); "#,##0" when none. */
  numFmt?: string;
  /** A pie's or doughnut's slice colours, in order (RRGGBB). */
  colors?: string[];
  /** The bars' gap, in % of a bar (70 when none). */
  gap?: number;
  /** Where it sits: its top-left cell (0-based column and row) and its size in cells. */
  at: { col: number; row: number; cols: number; rows: number };
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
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
  const data = `<c:cat><c:strRef><c:f>${ref(sheet, c.catCol, c.from, c.to)}</c:f></c:strRef></c:cat><c:val><c:numRef><c:f>${ref(sheet, s.col, c.from, c.to)}</c:f></c:numRef></c:val>`;
  const labels = !!c.labels && !s.dashed && !s.hidden;
  if (s.hidden) return `<c:ser>${head}<c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr><c:invertIfNegative val="0"/>${data}</c:ser>`;
  if (s.kind === "bar") return `<c:ser>${head}${fill(s.color)}<c:invertIfNegative val="0"/>${dLbls(labels && (!c.stacked || c.series.some((x) => x.hidden)), c.numFmt ?? "#,##0", c.stacked ? undefined : "outEnd")}${data}</c:ser>`;
  if (s.kind === "area") return `<c:ser>${head}${fill(s.color)}${data}</c:ser>`;
  return `<c:ser>${head}${stroke(s.color, s.dashed)}<c:marker><c:symbol val="${s.dashed ? "none" : "circle"}"/>${s.dashed ? "" : `<c:size val="5"/>${fill(s.color)}`}</c:marker>${dLbls(labels, c.numFmt ?? "#,##0", "t")}${data}<c:smooth val="0"/></c:ser>`;
}

const axes = (horizontal: boolean, fmt: string) =>
  `<c:catAx><c:axId val="${AX_CAT}"/><c:scaling><c:orientation val="${horizontal ? "maxMin" : "minMax"}"/></c:scaling><c:delete val="0"/><c:axPos val="${horizontal ? "l" : "b"}"/><c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:spPr><a:ln w="9525"><a:solidFill><a:srgbClr val="9CA3AF"/></a:solidFill></a:ln></c:spPr>${txt(900, false)}<c:crossAx val="${AX_VAL}"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>`
  + `<c:valAx><c:axId val="${AX_VAL}"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="${horizontal ? "b" : "l"}"/><c:majorGridlines><c:spPr><a:ln w="6350"><a:solidFill><a:srgbClr val="E5E7EB"/></a:solidFill></a:ln></c:spPr></c:majorGridlines><c:numFmt formatCode="${esc(fmt)}" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:spPr><a:ln><a:noFill/></a:ln></c:spPr>${txt(900, false)}<c:crossAx val="${AX_CAT}"/><c:crosses val="${horizontal ? "max" : "autoZero"}"/><c:crossBetween val="between"/></c:valAx>`;

const AX_X = 500003;
/** A value axis (a scatter's two, a radar's one). */
const valAx = (id: number, cross: number, pos: string, fmt: string, grid = true) =>
  `<c:valAx><c:axId val="${id}"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="${pos}"/>${grid ? '<c:majorGridlines><c:spPr><a:ln w="6350"><a:solidFill><a:srgbClr val="E5E7EB"/></a:solidFill></a:ln></c:spPr></c:majorGridlines>' : ""}<c:numFmt formatCode="${esc(fmt)}" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:spPr><a:ln w="9525"><a:solidFill><a:srgbClr val="9CA3AF"/></a:solidFill></a:ln></c:spPr>${txt(900, false)}<c:crossAx val="${cross}"/><c:crosses val="autoZero"/><c:crossBetween val="midCat"/></c:valAx>`;

/** One chart's part. */
export function chartXml(c: NativeChart, sheet: string): string {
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
    const tag = c.form === "doughnut" ? "doughnutChart" : "pieChart";
    plot = `<c:${tag}><c:varyColors val="1"/><c:ser><c:idx val="0"/><c:order val="0"/><c:tx><c:strRef><c:f>${ref(sheet, s.col, s.nameRow)}</c:f></c:strRef></c:tx>${pts}`
      + `<c:dLbls><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>${txt(900, true)}<c:dLblPos val="bestFit"/><c:showLegendKey val="0"/><c:showVal val="0"/><c:showCatName val="1"/><c:showSerName val="0"/><c:showPercent val="1"/><c:showBubbleSize val="0"/><c:showLeaderLines val="1"/></c:dLbls>`
      + `<c:cat><c:strRef><c:f>${ref(sheet, c.catCol, c.from, c.to)}</c:f></c:strRef></c:cat><c:val><c:numRef><c:f>${ref(sheet, s.col, c.from, c.to)}</c:f></c:numRef></c:val></c:ser><c:firstSliceAng val="0"/>${c.form === "doughnut" ? '<c:holeSize val="58"/>' : ""}</c:${tag}>`;
  } else {
    const bars = c.series.map((s, i) => [s, i] as const).filter(([s]) => s.kind === "bar");
    const lines = c.series.map((s, i) => [s, i] as const).filter(([s]) => s.kind === "line");
    const areas = c.series.map((s, i) => [s, i] as const).filter(([s]) => s.kind === "area");
    const ids = `<c:axId val="${AX_CAT}"/><c:axId val="${AX_VAL}"/>`;
    plot = (areas.length ? `<c:areaChart><c:grouping val="${c.stacked === "percent" ? "percentStacked" : c.stacked ? "stacked" : "standard"}"/><c:varyColors val="0"/>${areas.map(([s, i]) => seriesXml(c, sheet, s, i)).join("")}${ids}</c:areaChart>` : "")
      + (bars.length ? `<c:barChart><c:barDir val="${c.horizontal ? "bar" : "col"}"/><c:grouping val="${grouping}"/><c:varyColors val="0"/>${bars.map(([s, i]) => seriesXml(c, sheet, s, i)).join("")}<c:gapWidth val="${c.gap ?? 70}"/>${c.stacked ? '<c:overlap val="100"/>' : '<c:overlap val="-10"/>'}${ids}</c:barChart>` : "")
      + (lines.length ? `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${lines.map(([s, i]) => seriesXml(c, sheet, s, i)).join("")}<c:marker val="1"/>${ids}</c:lineChart>` : "")
      + axes(!!c.horizontal && !lines.length && !areas.length, c.stacked === "percent" ? "0%" : c.numFmt ?? "#,##0");
  }
  const title = `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1200" b="1"/></a:pPr><a:r><a:rPr lang="en-US" sz="1200" b="1"><a:solidFill><a:srgbClr val="111827"/></a:solidFill></a:rPr><a:t>${esc(c.title)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>`;
  const legend = c.series.filter((x) => !x.hidden).length > 1 || c.form === "pie" || c.form === "doughnut" ? `<c:legend><c:legendPos val="b"/><c:overlay val="0"/>${txt(900, false)}</c:legend>` : "";
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<c:chartSpace ${NS}><c:roundedCorners val="0"/><c:chart>${title}<c:autoTitleDeleted val="0"/><c:plotArea><c:layout/>${plot}</c:plotArea>${legend}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart><c:spPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:ln w="9525"><a:solidFill><a:srgbClr val="E5E7EB"/></a:solidFill></a:ln></c:spPr></c:chartSpace>`;
}

function drawingXml(charts: readonly NativeChart[], firstRel: number): string {
  const anchors = charts.map((c, i) => `<xdr:twoCellAnchor editAs="oneCell"><xdr:from><xdr:col>${c.at.col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${c.at.row}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>${c.at.col + c.at.cols}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${c.at.row + c.at.rows}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>`
    + `<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${i + 2}" name="Chart ${i + 1}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm>`
    + `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="rId${firstRel + i}"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>`).join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${anchors}</xdr:wsDr>`;
}

const RELS_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">';
const T_DRAWING = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing";
const T_CHART = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart";

/** The file with each sheet's charts added (sheets named as in the workbook). */
export async function addNativeCharts(file: Uint8Array, charts: ReadonlyMap<string, readonly NativeChart[]>): Promise<Uint8Array> {
  if (![...charts.values()].some((c) => c.length)) return file;
  const zip = await JSZip.loadAsync(file);
  const book = await zip.file("xl/workbook.xml")!.async("string");
  const bookRels = await zip.file("xl/_rels/workbook.xml.rels")!.async("string");
  let types = await zip.file("[Content_Types].xml")!.async("string");
  let chartNo = 0, drawingNo = 0;
  for (const [name, list] of charts) {
    if (!list.length) continue;
    const sheet = [...book.matchAll(/<sheet\b[^>]*>/g)].map((m) => m[0]).find((t) => t.includes(`name="${esc(name)}"`));
    const rid = sheet?.match(/r:id="([^"]+)"/)?.[1];
    const target = rid
      ? bookRels.match(new RegExp(`<Relationship[^>]*Id="${rid}"[^>]*Target="([^"]+)"`))?.[1] ?? bookRels.match(new RegExp(`<Relationship[^>]*Target="([^"]+)"[^>]*Id="${rid}"`))?.[1]
      : undefined;
    if (!target) continue;
    const sheetPath = `xl/${target.replace(/^\/?xl\//, "")}`, file = sheetPath.split("/").pop()!;
    const relsPath = `xl/worksheets/_rels/${file}.rels`;
    drawingNo++;
    // the drawing and its charts
    const rels = list.map((c, i) => {
      chartNo++;
      zip.file(`xl/charts/chart${chartNo}.xml`, chartXml(c, name));
      types = types.replace("</Types>", `<Override PartName="/xl/charts/chart${chartNo}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/></Types>`);
      return `<Relationship Id="rId${i + 1}" Type="${T_CHART}" Target="../charts/chart${chartNo}.xml"/>`;
    });
    zip.file(`xl/drawings/drawing${drawingNo}.xml`, drawingXml(list, 1));
    zip.file(`xl/drawings/_rels/drawing${drawingNo}.xml.rels`, `${RELS_HEAD}${rels.join("")}</Relationships>`);
    types = types.replace("</Types>", `<Override PartName="/xl/drawings/drawing${drawingNo}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>`);
    // the sheet points at its drawing (its own relationships kept: the hyperlinks)
    const had = zip.file(relsPath) ? await zip.file(relsPath)!.async("string") : `${RELS_HEAD}</Relationships>`;
    const used = new Set([...had.matchAll(/Id="([^"]+)"/g)].map((m) => m[1]));
    let n = 1; while (used.has(`rIdDr${n}`)) n++;
    const drId = `rIdDr${n}`;
    zip.file(relsPath, had.replace("</Relationships>", `<Relationship Id="${drId}" Type="${T_DRAWING}" Target="../drawings/drawing${drawingNo}.xml"/></Relationships>`));
    let xml = await zip.file(sheetPath)!.async("string");
    if (!/xmlns:r=/.test(xml.slice(0, 600))) xml = xml.replace("<worksheet ", '<worksheet xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ');
    const before = ["<legacyDrawing", "<legacyDrawingHF", "<picture", "<oleObjects", "<controls", "<webPublishItems", "<tableParts", "<extLst", "</worksheet>"].map((t) => xml.indexOf(t)).filter((i) => i >= 0);
    const at = Math.min(...before);
    xml = `${xml.slice(0, at)}<drawing r:id="${drId}"/>${xml.slice(at)}`;
    zip.file(sheetPath, xml);
  }
  zip.file("[Content_Types].xml", types);
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}
