import { useEffect, useState } from "react";

/** A feed that opens before one slow part of it is read: what is here now, and the whole once `later` brings it. A new feed
 *  starts over. */
export function useLater<T extends object>(first: T, later: Promise<T> | null): T {
  const [came, setCame] = useState<{ of: T; feed: T } | null>(null);
  useEffect(() => { let on = true; void later?.then((x) => { if (on) setCame({ of: first, feed: x }); }); return () => { on = false; }; }, [later, first]);
  return came?.of === first ? came.feed : first;
}
