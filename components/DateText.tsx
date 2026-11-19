import { formatDate, formatDateTime } from "@/lib/domain/format";

// A date in a table, written the app's one way (lib/domain/format.ts) for the
// person reading it. The Excel icon reads cells off the page
// (components/TableExport.tsx): `data-export` hands it the ISO day instead, so
// a sheet still sorts and filters by date.

/** A calendar day: "Sun 4 Oct" on screen, "2026-10-04" in the export. */
export function DayText({ day }: { day: string | Date | null | undefined }) {
  if (!day) return <>—</>;
  const iso = typeof day === "string" ? day.slice(0, 10) : day.toISOString().slice(0, 10);
  return <time dateTime={iso} data-export={iso}>{formatDate(day)}</time>;
}

/** A moment on the factory clock: "4 Oct 08:58" on screen; the export keeps
 *  `exportAs` (the full date and time the sheet has always carried). */
export function MomentText({ at, exportAs }: { at: string | Date | null | undefined; exportAs?: string }) {
  if (!at) return <>—</>;
  const iso = typeof at === "string" ? at : at.toISOString();
  return <time dateTime={iso} data-export={exportAs}>{formatDateTime(at)}</time>;
}
