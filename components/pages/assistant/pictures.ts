"use client";

import type { Taken } from "./TakeFile";

// Pictures taken out of the chat (Beda 27-12): a drawing as it stands on screen, and a paper's photo upright.

/** Sharp enough to be zoomed in: twice its size, and a narrow one of a phone wider still. */
const sharpOf = (wide: number): number => Math.max(2, 1600 / wide);
const blobOf = (canvas: HTMLCanvasElement, type: string): Promise<Blob | null> => new Promise((done) => canvas.toBlob(done, type, 0.92));
const loaded = async (href: string): Promise<HTMLImageElement> => { const img = new Image(); img.src = href; await img.decode(); return img; };

/** The letters of the page inside a picture: a picture fetches nothing, and in other letters its words take other room. */
let letters: Promise<string> | null = null;
const lettersOf = (): Promise<string> => (letters ??= (async () => {
  const used = [...document.fonts].filter((f) => f.status === "loaded"), rules = [...document.styleSheets].flatMap((s) => { try { return [...s.cssRules].map((r) => ({ r, base: s.href ?? location.href })); } catch { return []; } });
  const bare = (s: string) => s.replace(/["'\s]/g, "").toLowerCase();
  const wanted = rules.flatMap(({ r, base }) => (r instanceof CSSFontFaceRule && used.some((f) => bare(f.family) === bare(r.style.getPropertyValue("font-family")) && bare(f.unicodeRange) === bare(r.style.getPropertyValue("unicode-range") || "U+0-10FFFF")) ? [{ css: r.cssText, base }] : []));
  const said = await Promise.all(wanted.map(async ({ css, base }) => {
    const url = /url\("?([^")]+)"?\)/.exec(css)?.[1], file = url && await fetch(new URL(url, base)).then((x) => (x.ok ? x.blob() : null)).catch(() => null);
    if (!file) return "";
    const data = await new Promise<string>((done) => { const r = new FileReader(); r.onload = () => done(String(r.result)); r.readAsDataURL(file); });
    return css.replace(/src:[^;]+;/, `src:url("${data}");`);
  }));
  return said.join("");
})().catch(() => { letters = null; return ""; }));

/** What the drawing's frame shows, as a PNG. The frame holds no script and fetches nothing, and
 *  neither does the picture. */
export async function drawingPicture(frame: HTMLIFrameElement, name: string): Promise<Taken | string> {
  const page = frame.contentDocument, body = page?.body;
  if (!page || !body) return "The drawing is not ready yet. Try again.";
  const wide = Math.ceil(Math.max(frame.clientWidth, body.scrollWidth)), tall = Math.ceil(body.getBoundingClientRect().height), sharp = sharpOf(wide), w = Math.round(wide * sharp), h = Math.round(tall * sharp);
  const copy = page.documentElement.cloneNode(true) as HTMLElement, face = page.createElement("style");
  face.textContent = await lettersOf(); copy.querySelector("head")?.prepend(face);
  copy.querySelectorAll("meta").forEach((m) => m.remove());
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${wide} ${tall}"><foreignObject width="${wide}" height="${tall}">${new XMLSerializer().serializeToString(copy)}</foreignObject></svg>`;
  // an address of its own words: a picture read from a blob may not be drawn again
  const img = await loaded(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`), canvas = document.createElement("canvas"), pen = canvas.getContext("2d")!;
  canvas.width = w; canvas.height = h;
  pen.fillStyle = page.defaultView!.getComputedStyle(page.documentElement).backgroundColor;
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.drawImage(img, 0, 0);
  const file = await blobOf(canvas, "image/png");
  return file ? { file, name } : "The drawing could not be made into a picture. Try again.";
}

/** A kept paper: its photo turned as it is shown, or the PDF or sheet as it is. */
export async function paperFile(href: string, turn: number, name: string): Promise<Taken | string> {
  const file = await fetch(href).then((r) => (r.ok && !r.redirected ? r.blob() : null)).catch(() => null);
  if (!file) return "The paper did not come. Check your connection and try again.";
  if (!turn || !file.type.startsWith("image/")) return { file, name };
  const img = await createImageBitmap(file, { imageOrientation: "from-image" }), side = turn % 180 !== 0, canvas = document.createElement("canvas"), pen = canvas.getContext("2d")!;
  canvas.width = side ? img.height : img.width; canvas.height = side ? img.width : img.height;
  pen.translate(canvas.width / 2, canvas.height / 2);
  pen.rotate((turn * Math.PI) / 180);
  pen.drawImage(img, -img.width / 2, -img.height / 2);
  img.close();
  const upright = await blobOf(canvas, file.type);
  return { file: upright ?? file, name };
}

/** What of a part's look goes into its picture. */
const LOOK = ["align-items", "align-self", "background-color", "block-size", "border-bottom", "border-left", "border-right", "border-top", "border-radius", "box-sizing", "color", "column-gap", "display", "dominant-baseline", "fill", "fill-opacity", "flex", "flex-direction", "flex-wrap", "font-family", "font-size", "font-weight", "grid-column", "grid-row", "grid-template-columns", "grid-template-rows", "inline-size", "inset", "justify-content", "justify-items", "justify-self", "letter-spacing", "line-height", "list-style", "margin", "max-width", "min-width", "opacity", "overflow", "overflow-wrap", "padding", "position", "rotate", "row-gap", "stroke", "stroke-dasharray", "stroke-linecap", "stroke-linejoin", "stroke-width", "text-align", "text-anchor", "transform", "transform-origin", "white-space", "word-break", "z-index"];
const styleOf = (s: CSSStyleDeclaration): string => LOOK.map((k) => `${k}:${s.getPropertyValue(k)}`).join(";");

/** A drawing of the app as it stands on the page, with its title over it, as a PNG. */
export async function partPicture(part: HTMLElement, title: string, name: string): Promise<Taken | string> {
  const wide = Math.ceil(part.scrollWidth), tall = Math.ceil(part.scrollHeight), PAD = 16, HEAD = 40, w = wide + 2 * PAD, h = tall + 2 * PAD + HEAD, sharp = sharpOf(w), s = getComputedStyle(part);
  const copy = part.cloneNode(true) as HTMLElement, from = [part, ...part.querySelectorAll<HTMLElement | SVGElement>("*")], to = [copy, ...copy.querySelectorAll<HTMLElement | SVGElement>("*")];
  from.forEach((e, i) => {
    const look = getComputedStyle(e);
    to[i].setAttribute("style", styleOf(look));
    // words on one line stay on it: drawn again they come out a hair wider
    if (e instanceof HTMLElement && !e.childElementCount && e.textContent && look.display !== "inline" && e.clientHeight - parseFloat(look.paddingTop) - parseFloat(look.paddingBottom) < 1.9 * parseFloat(look.lineHeight || "0")) (to[i] as HTMLElement).style.whiteSpace = "nowrap";
    // a sign that only the page's own style draws stands as an element of the copy
    if (e instanceof HTMLElement) for (const side of ["::before", "::after"] as const) {
      const of = getComputedStyle(e, side);
      if (of.content === "none" || of.content === "normal" || of.display === "none") continue;
      const sign = document.createElement("span");
      sign.textContent = /^"(.*)"$/.exec(of.content)?.[1] ?? ""; sign.setAttribute("style", styleOf(of));
      if (side === "::before") to[i].prepend(sign); else to[i].append(sign);
    }
  });
  const page = document.createElement("div"), head = document.createElement("div");
  page.setAttribute("style", `box-sizing:border-box;width:${w}px;height:${h}px;padding:${PAD}px;background:${s.backgroundColor};color:${s.color};font-family:${s.fontFamily.replace(/"/g, "'")}`);
  head.setAttribute("style", `height:${HEAD}px;font-size:18px;font-weight:600`); head.setAttribute("dir", "auto"); head.textContent = title;
  const face = document.createElement("style");
  face.textContent = await lettersOf();
  page.append(face, head, copy);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(w * sharp)}" height="${Math.round(h * sharp)}" viewBox="0 0 ${w} ${h}"><foreignObject width="${w}" height="${h}">${new XMLSerializer().serializeToString(page)}</foreignObject></svg>`;
  const img = await loaded(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`), canvas = document.createElement("canvas");
  canvas.width = Math.round(w * sharp); canvas.height = Math.round(h * sharp);
  canvas.getContext("2d")!.drawImage(img, 0, 0);
  const file = await blobOf(canvas, "image/png");
  return file ? { file, name } : "The drawing could not be made into a picture. Try again.";
}
