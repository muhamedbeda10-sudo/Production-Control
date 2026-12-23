"use client";

import { useEffect } from "react";
import { hydrated } from "@/components/tableDom";
import { cellKind, columnKind, type CellKind } from "@/lib/domain/tableAlign";

// Every table lines its columns up the same way (Beda 15-12, #861): text left, figures right, a status or a short
// mark in the middle — decided from the cells themselves (lib/domain/tableAlign.ts) and written on them as
// `data-align`, which app/(now)/globals.css reads. A column's head follows its cells; a band over several columns sits in
// the middle. The trackers' stage grids (their frames `print-fit`) keep their own layout. Re-read as rows land or change.

const TABLES = "main table:not([data-flow])"; // the five pages' plain tables are laid out by hand (components/flow)
const SKIP = ".dt.print-fit, [data-align-off]";
const SAMPLE = 80; // rows read to decide a column

type Placed = { cell: HTMLTableCellElement; col: number };

/** Each cell of some rows with the column it starts in, rows spanned from above counted. */
function place(rows: readonly HTMLTableRowElement[]): Placed[] {
  const taken: number[][] = [];
  const out: Placed[] = [];
  rows.forEach((row, r) => {
    let col = 0;
    for (const cell of row.cells) {
      while (taken[r]?.[col]) col++;
      out.push({ cell, col });
      for (let dr = 0; dr < Math.max(1, cell.rowSpan); dr++) for (let dc = 0; dc < Math.max(1, cell.colSpan); dc++) (taken[r + dr] ??= [])[col + dc] = 1;
      col += Math.max(1, cell.colSpan);
    }
  });
  return out;
}

function kindOf(cell: HTMLTableCellElement): CellKind {
  // a figure the screen writes as a word (a report's zero as –, #1103) says so
  if (cell.dataset.kind === "num") return "num";
  const text = cell.textContent ?? "";
  const badge = cell.children.length === 1 && cell.firstElementChild!.hasAttribute("data-badge");
  const kind = cellKind(text, badge);
  // a cell of icons alone (a row's actions, a tick): a mark
  return kind === "blank" && cell.querySelector("svg, button, input") ? "mark" : kind;
}

function align(table: HTMLTableElement) {
  const body = Array.from(table.tBodies).flatMap((b) => Array.from(b.rows)).filter((r) => !r.hidden);
  const bodyCells = place(body.slice(0, SAMPLE)).filter((p) => p.cell.colSpan === 1 && p.cell.tagName === "TD");
  const byCol = new Map<number, CellKind[]>();
  for (const p of bodyCells) (byCol.get(p.col) ?? byCol.set(p.col, []).get(p.col)!).push(kindOf(p.cell));
  const kinds = new Map([...byCol].map(([c, ks]) => [c, columnKind(ks)]));
  const mark = (p: Placed, span: boolean) => {
    const k = span ? "mid" : kinds.get(p.col) ?? "text";
    if (p.cell.getAttribute("data-align") !== k) p.cell.setAttribute("data-align", k);
  };
  for (const p of place(body)) mark(p, p.cell.colSpan > 1);
  for (const sec of [table.tHead, table.tFoot]) if (sec) for (const p of place(Array.from(sec.rows))) mark(p, p.cell.colSpan > 1);
}

/** Mounted once in the layout, inside <main>; renders nothing. */
export function TableAlign() {
  useEffect(() => {
    const main = document.querySelector("main");
    if (!main) return;
    let frame = 0;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const run = () => {
      frame = 0;
      let waiting = false;
      for (const t of main.querySelectorAll<HTMLTableElement>(TABLES)) {
        if (t.closest(SKIP)) continue;
        if (hydrated(t)) align(t); else waiting = true;
      }
      clearTimeout(retry);
      if (waiting) retry = setTimeout(run, 250);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(run); };
    run();
    // its own attribute writes are not watched — only rows and text coming and going
    const mo = new MutationObserver(schedule);
    mo.observe(main, { childList: true, subtree: true, characterData: true });
    return () => { mo.disconnect(); if (frame) cancelAnimationFrame(frame); clearTimeout(retry); };
  }, []);
  return null;
}
