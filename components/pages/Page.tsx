"use client";

import type { ReactNode } from "react";

/** Hadi's `Page` (hadi-ui/templates), drawn here: the templates are one file (0.19.0), so its one line brought all of
 *  them to every page, four times over with the error pages (docs/performance.md 3). */
export const Page = ({ children, fill }: { children: ReactNode; fill?: boolean }) => <div className={fill ? "hd-fillpage" : "hd-page"}>{children}</div>;
