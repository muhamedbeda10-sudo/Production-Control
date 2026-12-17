/** The page's name in the top bar, for a screen reader only (Beda 17-12, #1182: no title on screen, the room goes to
 *  the page's filters; the sidebar lights the page): the page, and the view of it on screen ("Log › Attendance"). */
import type { NavHere } from "@/lib/domain/appNav";

export function TopPlace({ here }: {
  /** The section, page and view on screen (lib/domain/appNav navHere) — null off the menu. */
  here: NavHere;
}) {
  if (!here) return null;
  const { page, view } = here;
  return <span className="sr-only">{page.label}{view && view.label !== page.label ? ` › ${view.label}` : ""}</span>;
}
