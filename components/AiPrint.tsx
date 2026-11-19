"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Printer } from "lucide-react";
import { AiMarkdown } from "@/components/AiMarkdown";
import { naturalWidth } from "@/components/AiTableBlock";
import { useAsk } from "@/components/DataTable";
import { PrintHeader } from "@/components/PrintHeader";
import { AI_REPORT_TITLE_MAX, asksForSuggestions, printPartsOf, printableOf, reportTitleOf, type AiPrintMode } from "@/lib/domain/aiAnswer";
import { oneLine } from "@/lib/domain/aiExplain";
import { AI_PRINT_PAGES, printFit, type AiPrintPage } from "@/lib/domain/aiPrintFit";

// One AI report or answer on paper — or a PDF through the print dialog —
// alone, under the company's header, its charts drawn as they are on screen.
// The person names the report before it prints: the title offered is the
// heading the answer opens on, else the question — theirs to keep or change.
// It prints what was asked for: the assistant's own warnings and tips, its
// notes, the scope strip and a quoted question stay on screen, and its
// suggestions print only when the question asked for them — unless the person
// chooses otherwise in the same dialog.
// The sheet is laid out off screen first (a chart needs a width to draw at),
// fitted to the paper — its tables measured, the page turned landscape when
// one is too wide to read on a portrait page (or laid the way the person
// chose in the dialog), each table scaled just enough to fit and the charts
// redrawn at the page's width (lib/domain/aiPrintFit.ts) —
// then it is the only thing printed (globals.css: html.ai-printing), and it
// goes away when the dialog closes.

const PAGE_LABEL: Record<AiPrintPage, string> = { auto: "Automatic", portrait: "Portrait", landscape: "Landscape" };
const PAGES = AI_PRINT_PAGES.map((value) => ({ value, label: PAGE_LABEL[value] }));

/** Whether the browser lays the paper the way a page asks (@page size).
 *  Safari and every browser on an iPhone or iPad do not: there the paper's
 *  direction stays the print dialog's, so a report is fitted to the narrower
 *  portrait page — which a landscape one holds too — and the choice is not
 *  offered. */
const turnsPage = () => !(/AppleWebKit/.test(navigator.userAgent) && !/Chrome\/|Chromium\//.test(navigator.userAgent));

export function AiPrintButton({ title, text, asked = "", className = "" }: {
  title: string;
  text: string;
  /** The question the answer is for — its suggestions print when it asked for them. */
  asked?: string;
  className?: string;
}) {
  // what the sheet carries while it is printing — its title as the person
  // named it, its text and the way the page lies — null otherwise
  const [printing, setPrinting] = useState<{ title: string; text: string; page: AiPrintPage } | null>(null);
  const [ask, askDialog] = useAsk();
  const start = async () => {
    const own = reportTitleOf(text);
    const offered = own.title ?? title;
    const parts = printPartsOf(text);
    const modes: { value: AiPrintMode; label: string }[] = [
      { value: "report", label: "The report only" },
      ...(parts.suggestions ? [{ value: "suggestions" as const, label: "The report and its suggestions" }] : []),
      { value: "all", label: "Everything, as on screen" },
    ];
    const turns = turnsPage();
    const fallback: AiPrintMode = parts.suggestions && asksForSuggestions(`${asked} ${title}`) ? "suggestions" : "report";
    const v = await ask({
      title: "Print / PDF",
      icon: Printer,
      tone: "ai",
      fields: [
        { name: "title", label: "Report title", type: "text", defaultValue: offered, required: true, hint: "Printed at the top of the report, beside the ATC logo, and the PDF's file name." },
        ...(parts.suggestions || parts.notes
          ? [{ name: "mode", label: "What to print", type: "select" as const, defaultValue: fallback, options: modes, hint: "The report only leaves out the assistant's warnings, tips and notes, the scope line and its suggestions — they stay on screen." }]
          : []),
        ...(turns
          ? [{ name: "page", label: "Page", type: "select" as const, defaultValue: "auto", options: PAGES, hint: "Automatic turns the page landscape when a table is too wide to read on a portrait page." }]
          : []),
      ],
      confirmLabel: "Print",
    });
    if (!v) return;
    const named = oneLine(v.title, AI_REPORT_TITLE_MAX) || offered;
    const mode = modes.find((m) => m.value === v.mode)?.value ?? fallback;
    // the answer's own heading is not printed again under a header that carries it
    const page = turns ? AI_PRINT_PAGES.find((p) => p === v.page) ?? "auto" : "portrait";
    setPrinting({ title: named, text: printableOf(own.title === named ? own.body : text, mode), page });
  };
  return (
    <>
      <button
        type="button"
        className={`btn btn-sm btn-ghost no-print ${className}`}
        onClick={start}
        disabled={printing !== null}
        title="Print it, or save it as a PDF, with the company header"
      >
        <Printer size={14} aria-hidden /> Print / PDF
      </button>
      {askDialog}
      {printing !== null && createPortal(<PrintSheet title={printing.title} text={printing.text} page={printing.page} onDone={() => setPrinting(null)} />, document.body)}
    </>
  );
}

/** Once what is about to print is drawn — its images (the logo) loaded and
 *  laid out — so the print dialog never freezes a half-drawn page. */
export async function drawn(root: ParentNode | null): Promise<void> {
  const imgs = [...(root?.querySelectorAll("img") ?? [])];
  await Promise.all(imgs.map((img) => (img.complete ? null : new Promise((r) => { img.addEventListener("load", r, { once: true }); img.addEventListener("error", r, { once: true }); }))));
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  await new Promise((r) => setTimeout(r, 200));
}

function PrintSheet({ title, text, page, onDone }: { title: string; text: string; page: AiPrintPage; onDone: () => void }) {
  const sheet = useRef<HTMLDivElement>(null);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  }, [onDone]);

  useEffect(() => {
    const html = document.documentElement;
    html.classList.add("ai-printing");
    let printed = false;
    let cancelled = false;
    const finish = () => {
      if (!cancelled) done.current();
    };
    // the dialog closing — and, where a browser does not say so, the next
    // touch of the page after it
    const media = window.matchMedia("print");
    const onMedia = (e: MediaQueryListEvent) => {
      if (!e.matches && printed) finish();
    };
    const onTouch = () => {
      if (printed) finish();
    };
    window.addEventListener("afterprint", finish);
    media.addEventListener("change", onMedia);
    window.addEventListener("pointerdown", onTouch);
    window.addEventListener("keydown", onTouch);

    (async () => {
      await drawn(sheet.current);
      if (cancelled || !sheet.current) return;
      // what the page must hold: a sheet as wide as its cells make it, a
      // Markdown table as narrow as its long cells wrap to
      const tables = [...sheet.current.querySelectorAll<HTMLTableElement>("table.ai-tbl, table.md-table")];
      const fit = printFit(tables.map((t) => naturalWidth(t, t.classList.contains("ai-tbl") ? "max-content" : "min-content")), page);
      tables.forEach((t, i) => t.style.setProperty("--print-zoom", String(fit.zooms[i])));
      html.classList.add(fit.landscape ? "ai-print-landscape" : "ai-print-portrait");
      // the charts draw again at the width of the page they print on
      sheet.current.style.width = `${fit.width}px`;
      await drawn(sheet.current);
      if (cancelled) return;
      printed = true;
      window.print();
    })();

    return () => {
      cancelled = true;
      html.classList.remove("ai-printing", "ai-print-landscape", "ai-print-portrait");
      window.removeEventListener("afterprint", finish);
      media.removeEventListener("change", onMedia);
      window.removeEventListener("pointerdown", onTouch);
      window.removeEventListener("keydown", onTouch);
    };
  }, [page]);

  return (
    <div ref={sheet} className="ai-print-sheet" aria-hidden>
      <PrintHeader title={title} />
      <AiMarkdown text={text} className="ai-answer" />
    </div>
  );
}
