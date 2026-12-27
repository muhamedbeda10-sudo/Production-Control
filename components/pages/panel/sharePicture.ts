"use client";

import { formatDayShort, formatFigure } from "@/lib/domain/format";

// The picture sent to a department (ADR 0145): one thing to do, how many, for which order, how late, and where every part
// stands. Drawn on a canvas in the light look, whatever the screen's, in the application's own colours.

export interface ShareContent {
  /** The department it is for. */ to: string | null; day: string; /** The last papers counted, where that is another day. */ papersTo?: string; title: string;
  big: { n: number; words: string } | null; /** What it is about, a line each, the first in bold. */ about: string[];
  late: string | null; due: string | null;
  columns: string[]; rows: { key: string; name: string; need: number; cells: (number | null)[]; hold: number | null }[];
}

const WIDE = 1080, PAD = 64, ROW = 92, LEFT = 330;
type Colours = Record<"paper" | "card" | "ink" | "soft" | "line" | "track" | "ok" | "bad", string>;
/** Hadi's colours of the light look, read off a hidden part of the page. */
function colours(): Colours {
  const el = document.createElement("div");
  el.className = "hd-root"; el.dataset.theme = "light"; el.hidden = true;
  document.body.append(el);
  const s = getComputedStyle(el), of = (name: string) => s.getPropertyValue(name).trim() || "CanvasText";
  const all = { paper: of("--hd-bg"), card: of("--hd-surface"), ink: of("--hd-text"), soft: of("--hd-muted"), line: of("--hd-border"), track: of("--hd-quiet"), ok: of("--hd-brand"), bad: of("--hd-danger") };
  el.remove();
  return all;
}
/** Words over as many lines as they need. */
function lines(c: CanvasRenderingContext2D, words: string, wide: number): string[] {
  const out: string[] = [];
  for (const w of words.split(" ")) { const now = out.at(-1), next = now === undefined ? w : `${now} ${w}`; if (now === undefined || c.measureText(next).width > wide) out.push(w); else out[out.length - 1] = next; }
  return out;
}

export async function drawShare(x: ShareContent): Promise<Blob> {
  const col = colours(), family = getComputedStyle(document.querySelector(".hd-root") ?? document.body).fontFamily, font = (size: number, weight = 400) => `${weight} ${size}px ${family}`;
  await document.fonts.ready;
  const canvas = document.createElement("canvas"), c = canvas.getContext("2d");
  if (!c) throw new Error("no canvas");
  const inner = WIDE - PAD * 2;
  c.font = font(60, 800);
  const title = lines(c, x.title, inner);
  const bigHigh = x.big ? 190 : 0, lateHigh = x.late ? 112 : 0, aboutHigh = 40 + x.about.length * 48, gridHigh = x.rows.length ? 90 + x.rows.length * ROW : 0;
  const high = PAD + 48 + title.length * 72 + 24 + bigHigh + aboutHigh + lateHigh + gridHigh + 110;
  canvas.width = WIDE; canvas.height = high;
  const box = (l: number, t: number, w: number, h: number, r: number, fill: string, stroke?: string, wide = 2) => { c.beginPath(); c.roundRect(l, t, w, h, r); c.fillStyle = fill; c.fill(); if (stroke) { c.strokeStyle = stroke; c.lineWidth = wide; c.stroke(); } };
  const say = (words: string, l: number, t: number, f: string, fill: string, align: CanvasTextAlign = "left") => { c.font = f; c.fillStyle = fill; c.textAlign = align; c.fillText(words, l, t); };
  c.fillStyle = col.paper; c.fillRect(0, 0, WIDE, high);
  let y = PAD + 30;
  say(`${x.to ? `For ${x.to}, ` : ""}${formatDayShort(x.day)}`, PAD, y, font(32, 600), col.soft); y += 18;
  for (const l of title) { y += 72; say(l, PAD, y - 14, font(60, 800), col.ink); }
  y += 24;
  if (x.big) {
    say(formatFigure(x.big.n), PAD, y + 132, font(150, 800), col.ok);
    const at = PAD + c.measureText(formatFigure(x.big.n)).width + 32;
    c.font = font(38, 600);
    lines(c, x.big.words, WIDE - PAD - at).slice(0, 3).forEach((l, i, all) => say(l, at, y + 122 - (all.length - 1 - i) * 46, font(38, 600), col.ink));
    y += bigHigh;
  }
  x.about.forEach((l, i) => say(l, PAD, y + 40 + i * 48, font(i ? 32 : 38, i ? 400 : 700), i ? col.soft : col.ink)); y += aboutHigh;
  if (x.late) {
    box(PAD, y, inner, 84, 18, col.card, col.bad, 3);
    say(x.late, PAD + 28, y + 55, font(38, 800), col.bad);
    if (x.due) say(`due ${formatDayShort(x.due)}`, WIDE - PAD - 28, y + 54, font(32), col.soft, "right");
    y += lateHigh;
  }
  if (x.rows.length) {
    y += 20;
    const gap = 10, w = (inner - LEFT - gap * (x.columns.length - 1)) / x.columns.length;
    x.columns.forEach((h, i) => say(h, PAD + LEFT + i * (w + gap) + w / 2, y + 28, font(26, 600), col.soft, "center"));
    y += 46;
    for (const r of x.rows) {
      say(r.name, PAD, y + 52, font(32, 600), col.ink);
      r.cells.forEach((n, i) => {
        if (n === null) return;
        const l = PAD + LEFT + i * (w + gap), hold = r.hold === i, part = r.need ? Math.min(1, n / r.need) : 1;
        box(l, y, w, ROW - 14, 14, col.track);
        if (part > 0) { c.save(); c.beginPath(); c.roundRect(l, y, w, ROW - 14, 14); c.clip(); c.globalAlpha = 0.34; c.fillStyle = hold ? col.bad : col.ok; c.fillRect(l, y, w * part, ROW - 14); c.restore(); }
        if (hold) { c.beginPath(); c.roundRect(l, y, w, ROW - 14, 14); c.strokeStyle = col.bad; c.lineWidth = 4; c.stroke(); }
        say(formatFigure(n), l + w / 2, y + 51, font(34, 700), n ? col.ink : col.soft, "center");
      });
      y += ROW;
    }
    y += 24;
  }
  say("ATC", PAD, high - 40, font(32, 800), col.ok);
  say(`Papers to ${formatDayShort(x.papersTo ?? x.day)}`, WIDE - PAD, high - 40, font(28), col.soft, "right");
  return new Promise((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error("no picture"))), "image/png"));
}
