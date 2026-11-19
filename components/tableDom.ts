// What the DOM helpers around the tables share (components/TableCards,
// TableFill, ColumnOrder's engine, TouchLongPress): no React, only what React drew.

/** React has taken the element over — touching server-rendered markup before
 *  then is a hydration mismatch, so such a table waits for the next pass. */
export const hydrated = (el: Element) => Object.keys(el).some((k) => k.startsWith("__reactFiber$"));

/** A header cell's name as it reads on screen: the shared Th's label (not
 *  its long tooltip, nor its "?" mark), else the cell's text; a cell of a
 *  sign alone (🧱) takes its spoken name. */
export function headerText(cell: HTMLTableCellElement): string {
  const label = cell.querySelector(".dt-th-label");
  const own = label
    ? [...label.childNodes].filter((n) => !(n instanceof Element && n.classList.contains("dt-hint"))).map((n) => n.textContent ?? "").join(" ")
    : cell.textContent ?? "";
  const text = own.replace(/\s+/g, " ").trim();
  if (/\p{L}/u.test(text)) return text;
  return (cell.getAttribute("aria-label") ?? text).replace(/\s+/g, " ").trim();
}

/** The click that ends a gesture (a long press, a column dragged) is not a
 *  click on what it ended over: the next one is swallowed. */
export function swallowClick(ms = 700) {
  const stop = (e: Event) => { e.preventDefault(); e.stopPropagation(); };
  document.addEventListener("click", stop, { capture: true, once: true });
  setTimeout(() => document.removeEventListener("click", stop, { capture: true }), ms);
}
