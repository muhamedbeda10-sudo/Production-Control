"use client";

import { useEffect, useRef, type ComponentProps } from "react";
import { Tabs } from "hadi-next";

/** The views of a page. On a phone they stand on one line wider than the screen: the one shown is brought into sight. */
export function ViewTabs(p: ComponentProps<typeof Tabs>) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.querySelector("[aria-current], [aria-selected=true]")?.scrollIntoView({ inline: "center", block: "nearest" }); }, [p.value]);
  return <div ref={box} className="new-tabs"><Tabs {...p} /></div>;
}
