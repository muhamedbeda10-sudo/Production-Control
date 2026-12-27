"use client";

import { useLayoutEffect, useRef } from "react";
import { PartSign, partDrawing } from "./PartSign";

/** The parts' drawings over the columns named after them (#1343). Hadi's column takes words only for its head: until it
 *  takes a drawing too, the drawings stand here unseen and a copy of each is put into its head. One place to take out. */
export function HeadSigns({ columns }: { columns: readonly { id: string; name: string }[] }) {
  const box = useRef<HTMLSpanElement>(null);
  const drawn = columns.flatMap((c) => { const of = partDrawing(c.name); return of ? [{ id: c.id, of }] : []; });
  const key = drawn.map((d) => d.id).join("\n");
  useLayoutEffect(() => {
    const here = box.current, table = here?.parentElement;
    if (!here || !table || !key) return;
    const put = () => {
      for (const sign of here.children) {
        const id = (sign as HTMLElement).dataset.for!, head = table.querySelector(`thead th[data-column="${CSS.escape(id)}"]`);
        if (!head || head.querySelector(":scope > .part-head")) continue;
        const copy = document.createElement("span");
        copy.className = "part-head";
        copy.setAttribute("aria-hidden", "true");
        copy.append(...[...sign.childNodes].map((n) => n.cloneNode(true)));
        head.prepend(copy);
      }
    };
    put();
    // the table draws its head again when a column is moved, hidden or put back
    const watch = new MutationObserver(put);
    watch.observe(table, { childList: true, subtree: true });
    return () => { watch.disconnect(); table.querySelectorAll(".part-head").forEach((n) => n.remove()); };
  }, [key]);
  return drawn.length ? <span ref={box} hidden>{drawn.map((d) => <span key={d.id} data-for={d.id}><PartSign of={d.of} size={26} /></span>)}</span> : null;
}
