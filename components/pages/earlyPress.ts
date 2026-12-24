// Presses heard before anything else on the page. Hadi (0.17.4 on) drops the second press of a double one when the first
// opened a panel over that spot, at the window and before any listener put there later. A double press on a records row
// is about the row pressed first, though its photo opens over it, so it is heard here: the frame brings this file in,
// and it listens before Hadi's provider does.

const hearers = new Set<(e: MouseEvent) => void>();

if (typeof window !== "undefined") for (const name of ["click", "dblclick"] as const) window.addEventListener(name, (e) => hearers.forEach((hear) => hear(e)), true);

/** Hears every click and double click first; gives back what stops it. */
export function onEarlyPress(hear: (e: MouseEvent) => void): () => void {
  hearers.add(hear);
  return () => { hearers.delete(hear); };
}
