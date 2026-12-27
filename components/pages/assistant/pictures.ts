"use client";

import type { Taken } from "./TakeFile";

// Pictures taken out of the chat (Beda 27-12): a drawing as it stands on screen, and a paper's photo upright.

/** Sharp enough to be zoomed in: twice its size, and a narrow one of a phone wider still. */
const sharpOf = (wide: number): number => Math.max(2, 1600 / wide);
const blobOf = (canvas: HTMLCanvasElement, type: string): Promise<Blob | null> => new Promise((done) => canvas.toBlob(done, type, 0.92));
const loaded = async (href: string): Promise<HTMLImageElement> => { const img = new Image(); img.src = href; await img.decode(); return img; };

/** What the drawing's frame shows, as a PNG. The frame holds no script and fetches nothing, and
 *  neither does the picture. */
export async function drawingPicture(frame: HTMLIFrameElement, name: string): Promise<Taken | string> {
  const page = frame.contentDocument, body = page?.body;
  if (!page || !body) return "The drawing is not ready yet. Try again.";
  const wide = Math.ceil(Math.max(frame.clientWidth, body.scrollWidth)), tall = Math.ceil(body.getBoundingClientRect().height), sharp = sharpOf(wide), w = Math.round(wide * sharp), h = Math.round(tall * sharp);
  const copy = page.documentElement.cloneNode(true) as HTMLElement;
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
