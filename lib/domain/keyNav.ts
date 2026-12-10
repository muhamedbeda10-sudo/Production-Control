// The keyboard's walk through a list of choices — the filter dropdown
// (components/HoverSelect.tsx) and the row menu (components/ContextMenu.tsx):
// pure, so it is tested without a page.

/** The choice that letters typed in a row find (`query`, lower or upper
 *  case), looking on from `from` (-1: from the top): the next one whose label
 *  starts with them ("pl" → "Plan 49"). One letter typed again and again
 *  ("ppp") walks through the labels that start with it. -1 when none does. */
export function typeAheadIndex(labels: readonly string[], query: string, from: number): number {
  if (!labels.length || !query) return -1;
  const q = query.toLowerCase();
  const same = [...q].every((c) => c === q[0]);
  const want = same ? q[0] : q;
  // a fresh letter looks past the choice it is on; more letters may still fit that one
  const start = from < 0 ? 0 : from + (same ? 1 : 0);
  for (let k = 0; k < labels.length; k++) {
    const i = (start + k) % labels.length;
    if (labels[i].toLowerCase().startsWith(want)) return i;
  }
  return -1;
}

/** The entry a key moves to among `count` (from `at`, -1 for none): the
 *  arrows go round, Home and End to either end; null for any other key. */
export function menuKeyTarget(key: string, at: number, count: number): number | null {
  if (count === 0) return null;
  switch (key) {
    case "ArrowDown": return at < 0 ? 0 : (at + 1) % count;
    case "ArrowUp": return at < 0 ? count - 1 : (at - 1 + count) % count;
    case "Home": return 0;
    case "End": return count - 1;
    default: return null;
  }
}
