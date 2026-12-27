import { Suspense, type ReactNode } from "react";
import { Loading, Page } from "@/components/pages/kit";
import { soonEnough } from "@/lib/server/soonEnough";

/** A part of a page as it opens: whole when it is ready within a moment, else `wait` stands in its place until it is
 *  read. A waiting mark that once stood is kept on the screen for 300 ms by React itself, so a part that is ready is
 *  never sent behind one (#1414). The boundary stands either way: a page read again keeps what is typed and open on it. */
export async function ready(part: Promise<ReactNode>, wait: ReactNode, within?: number): Promise<ReactNode> {
  const got = await soonEnough(part.then((is) => ({ is })), within);
  return <Suspense fallback={wait}>{got ? got.is : <Rest of={part} />}</Suspense>;
}
const Rest = ({ of }: { of: Promise<ReactNode> }) => of;

/** How long a whole page may take before its waiting mark: once that stands, the page comes 300 ms later at the least. */
const PAGE_MS = 350;
/** A whole page as it opens (docs/performance.md 7). */
export const opened = (page: Promise<ReactNode>): Promise<ReactNode> => ready(page, <Page><Loading rows={12} /></Page>, PAGE_MS);
