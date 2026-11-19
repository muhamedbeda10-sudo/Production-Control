"use client";

import { Children, cloneElement, createContext, isValidElement, memo, useContext, useMemo, useState, type ReactElement, type ReactNode } from "react";
import dynamic from "next/dynamic";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { Activity, AlertTriangle, BarChart3, BadgeCheck, CalendarClock, CheckCircle2, ChevronDown, ClipboardList, Crosshair, FileSpreadsheet, FileText, LayoutList, Lightbulb, ListChecks, ListTodo, Package, Search, ShieldAlert, StickyNote, XCircle, type LucideIcon } from "lucide-react";
import { isChartBlock } from "@/lib/domain/aiChart";
import { isTableBlock } from "@/lib/domain/aiTableBlock";
import { humanizeKey, looksLikeColumn, readableDate } from "@/lib/domain/fieldNames";
import { fileLinkHref, fileLinkId, fileLinkKind } from "@/lib/domain/aiFiles";
import { isHiddenFence, ltrRuns, safeHref, scopeLineOf } from "@/lib/domain/aiAnswer";
import { writesArabic } from "@/lib/domain/ai";
import { calloutOf, columnKind, figureColumns, groupedFigure, isFigure, sectionOf, TABLE_FOLD_AT, withoutCalloutMark, withoutLeadingEmoji, type SectionKind } from "@/lib/domain/aiTable";
import { downloadXlsx } from "@/components/ExportButton";

// An AI answer as it reads: Markdown (tables, lists, bold) in the app's own
// type. The answer as a whole reads in the language it was written in — an
// Arabic answer right to left — while each paragraph and cell still finds its
// own direction for an MO number or an English line inside it. A list keeps
// the answer's, so its bullets stay on one side whatever its items open with
// ("MO 4471 — …"). A table reads
// in the language of its head: Arabic columns right to left, columns named in
// English (the database's, an automation's rows) left to right — whatever the
// words around it. Column names written the database's way read as words,
// and dates as the app writes them, figures with their thousands separated.
// A table longer than a screen folds to its first rows with a button for
// the rest, and every table has its export to Excel. A ```chart block is
// drawn as a chart, and a ```table block (lib/domain/aiTableBlock.ts) as a
// sheet with grouped columns, tones and a Total row; a ```followups block (the next questions the assistant
// offers) is never drawn here — the chat draws it as buttons — nor a
// ```questions block (what it asks before it goes on: the chat's pop-up). A heading opens
// a section with the icon of what it is about (Summary, Causes, Suggestions
// …), bullets wear the brand's dot and numbered steps a numbered badge. A
// blockquote that opens with ⚠️, ✅, ❌ or 💡 is a callout in that tone, and the closing
// "Scope: …" line is a quiet strip. A link to a file the assistant made is a
// button — download it, or print it. In an Arabic answer a run of codes
// ("01564 – CB 00016S11") is kept together left to right, so the browser
// does not reorder its pieces around the Arabic. No raw HTML is
// rendered — only Markdown — and nothing in an answer is fetched from
// outside: no images, and outside links are text.

// The chart (and Recharts under it) is the heaviest thing an answer can carry,
// and most answers, reports and tasks carry none. It is split into its own
// chunk and fetched the first time a chart block is drawn, with a quiet
// placeholder of a chart's height in the meantime — the text around it
// paints first.
const AiChart = dynamic(() => import("@/components/AiChart").then((m) => m.AiChart), {
  loading: () => <div className="my-3 h-24 rounded-xl bg-surface-2/60 animate-pulse" aria-hidden />,
});
// a sheet (a ```table block) is lighter, but as rare: fetched the same way
const AiTableBlock = dynamic(() => import("@/components/AiTableBlock").then((m) => m.AiTableBlock), {
  loading: () => <div className="my-3 h-24 rounded-xl bg-surface-2/60 animate-pulse" aria-hidden />,
});

type HastNode = { type: string; tagName?: string; value?: string; properties?: { className?: unknown; href?: unknown }; children?: HastNode[] };

const textOf = (n: HastNode | undefined): string => (!n ? "" : n.type === "text" ? n.value ?? "" : (n.children ?? []).map(textOf).join(""));

/** What ties a bold lead to the words after it: space, a colon, a dash (a
 *  hyphen only with a space after it, so "-5%" keeps its sign). */
const LEAD_TIE = /^(?:[\s:：—–]|-(?=\s))+/;

/** A list item's opening in bold — "**Status:** Pending", "**Cut** — 94%":
 *  the bold words without their colon, whether a colon or a dash ties them
 *  to what follows, and that text. Null when the item does not open in bold
 *  or holds more than a line (a nested list, a paragraph). */
function boldLead(li: HastNode | undefined): { lead: string; colon: boolean; tied: boolean; after: string } | null {
  const kids = li?.children ?? [];
  const at = kids.findIndex((c) => c.type === "element" || (c.type === "text" && (c.value ?? "").trim() !== ""));
  if (at < 0 || kids[at].tagName !== "strong" || kids.some((c) => BLOCKS.has(c.tagName ?? ""))) return null;
  const bold = textOf(kids[at]).trim();
  const lead = bold.replace(/[:：]$/, "").trim();
  const rest = kids.slice(at + 1).map(textOf).join("");
  const tie = LEAD_TIE.exec(rest)?.[0] ?? "";
  const colon = lead !== bold;
  return lead ? { lead, colon, tied: colon || /[:：—–-]/.test(tie), after: rest.slice(tie.length) } : null;
}

/** A list item that opens with its label in bold — "**Status:** Pending":
 *  the label. */
function labelOf(li: HastNode | undefined): string | null {
  const b = boldLead(li);
  return b?.colon && b.lead.length <= 40 ? b.lead : null;
}

/** The kind of list an item sits in: a numbered step that opens in bold is
 *  titled by it, where a bullet's bold may just begin its sentence; a panel
 *  of fields lays its items out as tiles. */
const ListKind = createContext<"ul" | "ol" | "fields">("ul");

/** A list every item of which is "**Label:** value" — read as a panel of
 *  fields, the labels in a column, rather than as bullets. */
const isFieldList = (ul: HastNode | undefined): boolean => {
  const items = (ul?.children ?? []).filter((c) => c.tagName === "li");
  return items.length >= 2 && items.every((li) => labelOf(li) !== null);
};

/** The direction the text as a whole reads in — from its first letter. */
export function textDirection(text: string): "rtl" | "ltr" {
  const m = /[؀-ۿݐ-ݿ]|[A-Za-z]/.exec(text);
  return m && /[؀-ۿݐ-ݿ]/.test(m[0]) ? "rtl" : "ltr";
}

/** The table a cell sits in (set by the table): its heads, and which of its
 *  columns hold figures — with the cell's column (set by its row), what tells
 *  a figure from a name, and lines a column of figures up on the end side,
 *  its head with it. */
const TableShape = createContext<{ heads: string[]; figure: boolean[] }>({ heads: [], figure: [] });

/** The children with a leading mark taken off their first text, however
 *  deep it sits (a bold heading, a callout's paragraph) — the icon stands for
 *  it: a callout's ⚠️ ✅ ❌ 💡, a heading's emoji. */
function withoutMark(nodes: ReactNode, strip: (text: string) => string = withoutCalloutMark): ReactNode {
  const list = Children.toArray(nodes);
  // the first node that is not the newline between blocks
  const at = list.findIndex((n) => !(typeof n === "string" && n.trim() === ""));
  if (at < 0) return nodes;
  const first = list[at];
  const stripped = typeof first === "string"
    ? strip(first)
    : isValidElement<{ children?: ReactNode }>(first) ? cloneElement(first, { children: withoutMark(first.props.children, strip) }) : first;
  return list.map((n, i) => (i === at ? stripped : n));
}

/** An item's own direction, inside a list that keeps the answer's: Arabic
 *  when it holds an Arabic word at all (an "MO 4471 — مستني صاج" line reads
 *  as the Arabic it is), else left to right — an English line in an Arabic
 *  answer keeps its full stop at its end. */
const itemDirection = (text: string): "rtl" | "ltr" => (writesArabic(text) ? "rtl" : "ltr");

/** The elements that make a list item more than a line of text. */
const BLOCKS = new Set(["p", "ul", "ol", "pre", "table", "blockquote", "h1", "h2", "h3", "h4", "h5", "h6", "hr"]);

const CALLOUT = {
  warn: { icon: AlertTriangle, label: "Warning" },
  ok: { icon: CheckCircle2, label: "In order" },
  bad: { icon: XCircle, label: "Problem" },
  info: { icon: Lightbulb, label: "Note" },
} as const;

/** The icon and tone of each kind of section an answer has. */
const SECTION: Record<SectionKind, { icon: LucideIcon; tone: string }> = {
  summary: { icon: ClipboardList, tone: "brand" },
  details: { icon: ListChecks, tone: "info" },
  causes: { icon: Search, tone: "info" },
  suggestions: { icon: Lightbulb, tone: "warn" },
  risks: { icon: ShieldAlert, tone: "bad" },
  next: { icon: ListTodo, tone: "brand" },
  status: { icon: Activity, tone: "info" },
  schedule: { icon: CalendarClock, tone: "info" },
  material: { icon: Package, tone: "warn" },
  quality: { icon: BadgeCheck, tone: "ok" },
  figures: { icon: BarChart3, tone: "brand" },
  notes: { icon: StickyNote, tone: "muted" },
  other: { icon: LayoutList, tone: "brand" },
};

/** A heading as a section's head: the icon of what it is about, then its
 *  words — a leading emoji the model put there gives way to the icon. */
function SectionHead({ level, node, children }: { level: "major" | "minor"; node: HastNode | undefined; children: ReactNode }) {
  const text = textOf(node);
  const { icon: Icon, tone } = SECTION[sectionOf(text)];
  // a heading that is only an emoji keeps it — there is nothing else to read
  const words = withoutLeadingEmoji(text).trim() === "" ? children : withoutMark(children, withoutLeadingEmoji);
  const Tag = level === "major" ? "h3" : "h4";
  return (
    <Tag dir="auto" className={`ai-h ai-h-${level} ai-tone-${tone}`}>
      <span className="tone-tile tone-tile-soft ai-h-icon" aria-hidden><Icon size={level === "major" ? 15 : 13} /></span>
      <span className="min-w-0">{words}</span>
    </Tag>
  );
}

/** A table read off its tree: its heads as text, its rows as {column:
 *  value} for the export (the columns read as words), and which of its
 *  columns hold figures. */
function readTable(table: HastNode | undefined): { heads: string[]; figure: boolean[]; rows: Record<string, string>[] } {
  const head = table?.children?.find((c) => c.tagName === "thead")?.children?.find((c) => c.tagName === "tr");
  const heads = (head?.children ?? []).filter((c) => c.tagName === "th").map((c) => textOf(c).trim());
  const columns = heads.map((t, i) => (looksLikeColumn(t) ? humanizeKey(t) : t) || `Column ${i + 1}`);
  const body = table?.children?.find((c) => c.tagName === "tbody");
  const cells = (body?.children ?? []).filter((r) => r.tagName === "tr").map((r) => (r.children ?? []).filter((c) => c.tagName === "td").map((c) => textOf(c).trim()));
  const rows = cells.map((row) => Object.fromEntries(columns.map((col, i) => [col, row[i] ?? ""])));
  return { heads, figure: figureColumns(heads, cells), rows };
}

/** A head cell: over a column of figures it lines up on the end side with
 *  them. */
function Th({ col, children }: { col: number | undefined; children: ReactNode }) {
  const { figure } = useContext(TableShape);
  return <th scope="col" className={col !== undefined && figure[col] ? "num" : ""}>{children}</th>;
}

/** A body cell: a figure (grouped, on the end side), a dash in a column of
 *  figures (on their side), a name in a column of names (an MO stays on
 *  the start side with the names, as on every tracker), a long text with
 *  room to read as lines, or what it is. */
function Td({ text, col, children }: { text: string; col: number | undefined; children: ReactNode }) {
  const { heads, figure } = useContext(TableShape);
  const head = col !== undefined ? heads[col] : undefined;
  const kind = head === undefined ? "unknown" : columnKind(head);
  const grouped = groupedFigure(text, kind);
  if (grouped) return <td className="num ltr" title={text.trim()}>{grouped}</td>;
  const num = kind === "id" ? false : isFigure(text) || (col !== undefined && figure[col]);
  // a long text gets room to read as lines, not a word to a line
  return <td className={num ? "num ltr" : text.length > 40 ? "cell-wide" : ""} dir="auto">{children}</td>;
}

/** A Markdown table: its export, and — past TABLE_FOLD_AT rows — folded to
 *  its first rows with a button for the rest (the printout shows them all). */
function MdTable({ node, children, dir }: { node: HastNode | undefined; children: ReactNode; dir: "rtl" | "ltr" }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  // read once per table, not on every streamed token
  const { shape, rows } = useMemo(() => {
    const { heads, figure, rows } = readTable(node);
    return { shape: { heads, figure }, rows };
  }, [node]);
  const folded = rows.length > TABLE_FOLD_AT && !open;
  return (
    <div className={`my-3 md-table-wrap ${folded ? "md-table-folded" : ""}`} dir={dir}>
      <div className="overflow-x-auto rounded-lg border">
        <TableShape.Provider value={shape}>
          <table className="md-table w-full">{children}</table>
        </TableShape.Provider>
      </div>
      <div className="md-table-foot no-print">
        <span className="text-muted tabnum">{rows.length} row{rows.length === 1 ? "" : "s"}</span>
        {rows.length > TABLE_FOLD_AT && (
          <button type="button" className="btn btn-ghost btn-sm text-xs" onClick={() => setOpen((v) => !v)} aria-expanded={!folded}>
            <ChevronDown size={13} className={`transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
            {folded ? `Show all ${rows.length}` : `Show the first ${TABLE_FOLD_AT}`}
          </button>
        )}
        {rows.length > 0 && (
          <button
            type="button"
            className="btn btn-ghost btn-sm text-xs"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try { await downloadXlsx(rows, "ai-table.xlsx", "Data"); } finally { setBusy(false); }
            }}
            title="Export this table to Excel"
          >
            <FileSpreadsheet size={13} className="text-ok-fg" aria-hidden /> {busy ? "Preparing…" : "Excel"}
          </button>
        )}
      </div>
    </div>
  );
}

/** A Markdown heading of the level given, as a section's head. */
const heading = (level: "major" | "minor"): Components["h1"] => function Heading({ children, node }) {
  return <SectionHead level={level} node={node as HastNode | undefined}>{children}</SectionHead>;
};

function components(streaming: boolean, mayOpen: (fileId: number) => boolean): Components {
  return {
    p: ({ children, node }) => {
      // the closing scope line — the line, the period, the moment — as a strip
      const scope = scopeLineOf(textOf(node as HastNode | undefined));
      if (scope) return (
        <p className="ai-scope" dir="auto" title="The line, the period and the moment the figures were read">
          <Crosshair size={12} aria-hidden />
          <span>{scope}</span>
        </p>
      );
      return <p dir="auto" className="my-2.5">{children}</p>;
    },
    ul: ({ children, node }) =>
      isFieldList(node as HastNode | undefined) ? (
        <ListKind.Provider value="fields"><ul role="list" className="ai-fields">{children}</ul></ListKind.Provider>
      ) : (
        <ListKind.Provider value="ul"><ul role="list" className="ai-ul">{children}</ul></ListKind.Provider>
      ),
    // numbered steps wear a numbered badge; a list that starts past 1 counts
    // on from there (the badge by its counter, a screen reader by its start)
    ol: ({ children, start }) => (
      <ListKind.Provider value="ol">
        <ol role="list" start={start} className="ai-ol" style={start && start > 1 ? { counterReset: `ai-ol ${start - 1}` } : undefined}>{children}</ol>
      </ListKind.Provider>
    ),
    li: ListItem,
    h1: heading("major"),
    h2: heading("major"),
    h3: heading("minor"),
    h4: heading("minor"),
    // a link into the app is a link; anything outside is shown, not followed —
    // a row of data could tell the model to put figures in an address. A file
    // the assistant made is a button in the chat it was made in; shared onward
    // (the inbox, a task) it stays the asker's, so it reads as plain text
    a: ({ children, href }) => {
      const file = href ? fileLinkKind(href) : null;
      // an answer from before the PDF still says "Print" on its second link
      if (file) return mayOpen(fileLinkId(href!)) ? <FileLink kind={file} href={fileLinkHref(href!)}>{file === "pdf" ? "PDF" : children}</FileLink> : <span>{file === "pdf" ? "PDF" : children}</span>;
      return href && safeHref(href) ? (
        <a href={href} className="text-brand-ink underline underline-offset-2">{children}</a>
      ) : (
        <span>{children}{href ? <span className="text-muted text-xs ltr"> ({href})</span> : null}</span>
      );
    },
    // nothing in an answer loads from anywhere
    img: () => null,
    blockquote: ({ children, node }) => {
      const tone = calloutOf(textOf(node as HastNode | undefined));
      if (!tone) return <blockquote dir="auto" className="my-2.5 border-s-2 border-[var(--border-strong)] ps-3 text-muted">{children}</blockquote>;
      const { icon: Icon, label } = CALLOUT[tone];
      return (
        <div dir="auto" className={`ai-callout ai-callout-${tone}`} role="note">
          <Icon size={16} className="ai-callout-icon" aria-label={label} />
          <div className="min-w-0">{withoutMark(children)}</div>
        </div>
      );
    },
    hr: () => <hr className="my-4 border-[var(--border)]" />,
    table: ({ children, node }) => {
      const head = (node as HastNode | undefined)?.children?.find((c) => c.tagName === "thead");
      return <MdTable node={node as HastNode | undefined} dir={textDirection(textOf(head))}>{children}</MdTable>;
    },
    thead: ({ children }) => <thead>{children}</thead>,
    // the rows past the fold are marked, so a folded table hides them
    tbody: ({ children }) => <tbody>{Children.map(children, (c, i) => (isValidElement(c) && i >= TABLE_FOLD_AT ? cloneElement(c as ReactElement<{ className?: string }>, { className: "md-row-over" }) : c))}</tbody>,
    // each cell told its column, so a figure in a column of names stays a name
    tr: ({ children, className }) => <tr className={className}>{Children.map(children, (c, i) => (isValidElement(c) ? cloneElement(c as ReactElement<{ col?: number }>, { col: i }) : c))}</tr>,
    th: ({ children, node, ...rest }) => {
      const text = textOf(node as HastNode | undefined);
      return <Th col={(rest as { col?: number }).col}>{looksLikeColumn(text) ? humanizeKey(text) : children}</Th>;
    },
    td: ({ children, node, ...rest }) => {
      const text = textOf(node as HastNode | undefined);
      const date = readableDate(text);
      if (date) return <td className="whitespace-nowrap" title={text}>{date}</td>;
      const col = (rest as { col?: number }).col;
      return <Td text={text} col={col}>{children}</Td>;
    },
    code: ({ children, className }) => <code className={`${className ?? ""} px-1 py-0.5 rounded bg-surface-2 ltr`}>{children}</code>,
    pre: ({ node, children }) => {
      const code = (node as HastNode | undefined)?.children?.find((c) => c.type === "element");
      if (code?.tagName === "code") {
        const cls = Array.isArray(code.properties?.className) ? (code.properties.className as unknown[]).map(String) : [];
        const lang = cls.find((c) => c.startsWith("language-"))?.slice("language-".length) ?? "";
        const source = textOf(code);
        // a chart's JSON draws as the chart, however its fence was labelled;
        // a sheet's (grouped columns, tones, a Total row) as the sheet
        if (isChartBlock(lang, source)) return <AiChart source={source} streaming={streaming} />;
        if (isTableBlock(lang, source)) return <AiTableBlock source={source} streaming={streaming} />;
        // the follow-ups (the chat's buttons) and the questions (its pop-up) are
        // never text here — nor while the fence's name is still being streamed
        if (isHiddenFence(lang)) return null;
      }
      return <pre className="my-2.5 p-3 rounded-lg bg-surface-2 overflow-x-auto text-xs ltr">{children}</pre>;
    },
  };
}

/** A list item: a field panel's tile (its label over its value), an item
 *  that opens on a bold lead (the lead its own line, what it means under
 *  it), or a line of text. A lead is a bold opening tied by a colon or a
 *  dash, or any numbered step's — "**3 MOs** are late" in a bullet is the
 *  start of its sentence. */
function ListItem({ children, node }: { children?: ReactNode; node?: unknown }) {
  const kind = useContext(ListKind);
  const item = node as HastNode | undefined;
  const b = boldLead(item);
  const lead = !b ? null : kind === "fields" ? (b.colon ? "field" : null) : b.lead.length <= 120 && (b.tied || kind === "ol") && /[\p{L}\p{N}]/u.test(b.after) ? "lead" : null;
  if (!b || !lead) {
    // a line of text reads in its own direction, its bullet on the list's side
    const inline = !(item?.children ?? []).some((c) => BLOCKS.has(c.tagName ?? ""));
    return <li>{inline ? <span dir={itemDirection(textOf(item))}>{children}</span> : children}</li>;
  }
  const items = Children.toArray(children);
  const rest = trimLead(items.slice(items.findIndex((c) => isValidElement(c)) + 1));
  const [head, body] = lead === "field" ? ["ai-field-label", "ai-field-value"] : ["ai-lead", "ai-lead-body"];
  // a field whose value is files the assistant made: its buttons in a row that
  // wraps, without the dots written between the links
  if (lead === "field" && holdsFile(item)) return (
    <li className="ai-field-files">
      <span className={head}><span dir={itemDirection(b.lead)}>{b.lead}</span></span>
      <span className={`${body} ai-files`}>{rest.filter((c) => typeof c !== "string" || /[\p{L}\p{N}]/u.test(c))}</span>
    </li>
  );
  return (
    <li>
      <span className={head}><span dir={itemDirection(b.lead)}>{b.lead}</span></span>
      <span className={body}><span dir={itemDirection(b.after)}>{rest}</span></span>
    </li>
  );
}

/** What follows a list item's bold lead, without the colon or dash and the
 *  space that tied it to the lead — it starts a line of its own. */
function trimLead(nodes: ReactNode[]): ReactNode[] {
  if (nodes.length > 0 && typeof nodes[0] === "string") return [nodes[0].replace(LEAD_TIE, ""), ...nodes.slice(1)];
  return nodes;
}

/** Whether a list item links to a file the assistant made. */
function holdsFile(n: HastNode | undefined): boolean {
  if (!n) return false;
  if (n.tagName === "a") return typeof n.properties?.href === "string" && fileLinkKind(n.properties.href) !== null;
  return (n.children ?? []).some(holdsFile);
}

/** A file the assistant made: download it, or open it laid out to print in a tab of its own. */
function FileLink({ kind, href, children }: { kind: "download" | "pdf"; href: string; children: ReactNode }) {
  const Icon = kind === "download" ? FileSpreadsheet : FileText;
  return (
    <a href={href} download title={kind === "pdf" ? "Download it as a PDF report, with the company header" : undefined} className="no-print btn btn-secondary btn-sm ai-file my-0.5 no-underline">
      <Icon size={14} className={kind === "download" ? "text-ok-fg" : "text-bad-fg"} aria-hidden /><span className="ai-file-name">{children}</span>
    </a>
  );
}

/** In a line that holds Arabic, each run of Latin and digits (an MO, a BOM,
 *  an item code with its number) as one <bdi>, so it reads in the order it
 *  was written. A paragraph, an item or a cell with no Arabic in it is left
 *  as it is — it reads left to right whole — and so are code spans and blocks. */
function isolateCodes() {
  const walk = (n: HastNode, arabic: boolean) => {
    if (!n.children || n.tagName === "code" || n.tagName === "pre") return;
    const inArabic = TEXT_BLOCKS.has(n.tagName ?? "") ? writesArabic(textOf(n)) : arabic;
    n.children = n.children.flatMap((c): HastNode[] => {
      if (c.type !== "text") { walk(c, inArabic); return [c]; }
      if (!inArabic) return [c];
      return ltrRuns(c.value ?? "").map((r) => (r.ltr ? { type: "element", tagName: "bdi", properties: {}, children: [{ type: "text", value: r.text }] } : { type: "text", value: r.text }));
    });
  };
  return (tree: HastNode) => walk(tree, false);
}
/** The elements whose own text decides whether codes in them sit in Arabic. */
const TEXT_BLOCKS = new Set(["p", "li", "td", "th", "blockquote", "h1", "h2", "h3", "h4", "h5", "h6"]);
const REMARK = [remarkGfm];
const REHYPE_ARABIC = [isolateCodes];
const REHYPE_NONE: never[] = [];

const LIVE = components(true, () => true);
const DONE = components(false, () => true);
const SHARED = components(false, () => false);

/** Parsed again only when its text changes — not on every streamed token
 *  of the answer after it. `shared`: an answer read away from its chat (the
 *  inbox, a task) — the files it links to are the asker's, so they are not
 *  offered there, except the `files` the reader may open (an automation's
 *  report carries its Excel to its recipients, AiInboxItem.fileIds). */
export const AiMarkdown = memo(function AiMarkdown({ text, streaming = false, shared = false, files, className = "" }: { text: string; streaming?: boolean; shared?: boolean; files?: readonly number[]; className?: string }) {
  // keyed on the ids themselves: the inbox hands a new array on every reload
  const key = shared && files && files.length > 0 ? files.join(",") : "";
  const carried = useMemo(() => (key ? components(false, (id) => key.split(",").includes(String(id))) : null), [key]);
  return (
    <div className={`ai-md min-w-0 ${className}`} dir={textDirection(text)}>
      <ReactMarkdown remarkPlugins={REMARK} rehypePlugins={writesArabic(text) ? REHYPE_ARABIC : REHYPE_NONE} components={streaming ? LIVE : shared ? (carried ?? SHARED) : DONE}>
        {text}
      </ReactMarkdown>
    </div>
  );
});
