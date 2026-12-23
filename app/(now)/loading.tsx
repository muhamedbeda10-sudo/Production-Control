import { TableSkeleton } from "@/components/TableSkeleton";

// The instant loading state for every page: shown the moment a tab is
// clicked while the page's data streams in, and prefetched with the link so
// navigation never waits on the server to show something. Shaped like the
// pages (#865): the title and filters sit in the top bar, so the body is the
// one row of tabs and the table under it.
export default function Loading() {
  return (
    <div className="animate-pulse space-y-3" aria-busy="true" aria-label="Loading">
      <div className="flex gap-6 border-b pb-2.5 pt-1">
        <div className="h-4 w-20 rounded bg-surface-2" />
        <div className="h-4 w-24 rounded bg-surface-2" />
        <div className="h-4 w-16 rounded bg-surface-2" />
      </div>
      <TableSkeleton rows={8} />
    </div>
  );
}
