// Keeping a tab where it was left — the pure part of components/RememberLastVisit.tsx.
//
// A tab's page writes its URL (its filters) to the browser each time it
// changes, and a bare arrival reopens that URL. A tab whose views share one
// path and differ by `?view=` (Consumables: log / dashboard)
// keeps one memory per VIEW as well, so the dashboard's period, BOM and
// product survive a visit to the log, and the view switch (`?view=dashboard`,
// nothing else) reopens the dashboard as it was left, not on its defaults.
//
// The product line (?line=) is not written into a line's own memory: a line the
// address names rides along — it neither makes an arrival "explicit" nor is
// lost when the tab's last URL is reopened. Each line keeps its own memory (the
// component keys it by line), so one line's filters never reopen on the other.
//
// A screen with no line in its address opens on the person's own line — but
// one with a line switch of its own (Plan Tracker, Daily log, Orders Registry)
// is left ON a line, so it keeps one more memory, across the lines
// (`lineMemory`): the tab's last URL with the line it was left on. An arrival
// naming no line reopens it — the panels' tracker, or the weekly plan, after a
// visit to a screen that carries no line back.

import { LINE_PARAM, hrefWithLine, lineParam, type ProductLine } from "./lines";

export interface LastVisitInput {
  /** The browser key for the tab's last URL, e.g. "consumables:last". */
  storageKey: string;
  pathname: string;
  /** The query on screen, without "?". */
  qs: string;
  /** True on the first render after landing on the tab — the only time the
   *  tab's last URL is reopened from a bare path. */
  arriving: boolean;
  /** True when the view on screen is not the one before — the switch moves
   *  between views of one route, so the page is not mounted again. The
   *  view's own memory is reopened on an arrival or a switch. */
  viewChanged?: boolean;
  /** Query keys not carried to the next visit. */
  forget?: readonly string[];
  /** The query key that picks the view, and the view on screen (resolved by
   *  the page, so "/consumables" and "/consumables?view=log" are one view). */
  viewKey?: string;
  view?: string;
  /** Query keys the view switch carries from view to view (the Consumables
   *  period): they do not make a link explicit, and the value on the link
   *  is laid over the view's memory. */
  carry?: readonly string[];
  /** Set on a screen with a line switch of its own: the browser key of the
   *  tab's last URL on whichever line, and the person's own line — the one a
   *  URL naming none opens on, so it is not written into the memory. */
  lineMemory?: { key: string; own: ProductLine };
  /** Read a saved URL — null when none. */
  read: (key: string) => string | null;
}

export interface LastVisitPlan {
  /** Reopen this URL instead of the one on screen; nothing is saved then. */
  redirect: string | null;
  /** Write these — the overall last URL, and the view's own. */
  save: { key: string; url: string }[];
}

/** The address on screen: the path, and its query when it has one. */
export function addressOf(pathname: string, qs: string): string {
  return qs ? `${pathname}?${qs}` : pathname;
}

/** The key a view's own memory is kept under. */
export function viewStorageKey(storageKey: string, view: string): string {
  return `${storageKey}:${view}`;
}

export function planLastVisit(i: LastVisitInput): LastVisitPlan {
  const params = new URLSearchParams(i.qs);
  const line = lineParam(params.get(LINE_PARAM));
  params.delete(LINE_PARAM);
  const qs = params.toString();
  // a URL reopened keeps the line the address names
  const onLine = (url: string) => (line ? hrefWithLine(url, line) : url);
  const viewKey = i.viewKey ?? "view";
  const scoped = i.view !== undefined ? viewStorageKey(i.storageKey, i.view) : null;
  const here = addressOf(i.pathname, i.qs);
  const ours = (saved: string | null): saved is string => !!saved && saved.startsWith(`${i.pathname}?`);
  // an address kept before a key was forgotten still never reopens with it
  const unforgotten = (saved: string): string => {
    if (!i.forget?.length) return saved;
    const q = new URLSearchParams(saved.slice(i.pathname.length + 1));
    for (const k of i.forget) q.delete(k);
    return addressOf(i.pathname, q.toString());
  };

  // a screen with a line switch of its own, reached with no line named: the
  // line it was left on, as it was left there
  if (i.arriving && !qs && !line && i.lineMemory) {
    const saved = i.read(i.lineMemory.key);
    if (ours(saved) && unforgotten(saved) !== here) return { redirect: unforgotten(saved), save: [] };
  }

  // a bare path reopens what was left on the tab — on landing only: a view
  // switch to the bare path (Consumables' Log) means that view, not the last one
  if (i.arriving && !qs) {
    const saved = i.read(i.storageKey);
    if (ours(saved) && onLine(unforgotten(saved)) !== here) return { redirect: onLine(unforgotten(saved)), save: [] };
  }

  // the view switch alone (the view, and what the switch carries) reopens
  // that view as it was left, the carried values laid over it
  if ((i.arriving || i.viewChanged) && scoped && qs) {
    const carried = new Set([viewKey, ...(i.carry ?? [])]);
    if ([...params.keys()].every((k) => carried.has(k))) {
      const saved = i.read(scoped);
      if (ours(saved)) {
        const merged = new URLSearchParams(saved.slice(i.pathname.length + 1));
        for (const k of i.carry ?? []) {
          const v = params.get(k);
          if (v === null) merged.delete(k); else merged.set(k, v);
        }
        const target = onLine(merged.toString() ? `${i.pathname}?${merged}` : i.pathname);
        if (target !== here) return { redirect: target, save: [] };
      }
    }
  }

  // a change made on the page — the defaults included — is what is left
  for (const k of i.forget ?? []) params.delete(k);
  const kept = params.toString();
  const left = kept ? `${i.pathname}?${kept}` : i.pathname;
  const save = [{ key: i.storageKey, url: left }];
  if (i.lineMemory) save.push({ key: i.lineMemory.key, url: line !== i.lineMemory.own ? onLine(left) : left });
  if (scoped) {
    // the view's own memory names the view the page resolved, so an alias
    // ("?view=monthly") or a view switched off for now never reopens as another
    params.set(viewKey, i.view!);
    save.push({ key: scoped, url: `${i.pathname}?${params}` });
  }
  return { redirect: null, save };
}

/** A reopen on its way: the address it left and the one it opens. */
export interface Reopening { from: string; to: string }

/** What a reopen on its way asks at the address now on screen. "wait": still
 *  at the address it left — nothing is remembered yet. "again": a navigation
 *  of the page's own took its place (the tracker's ?closed= follows its Status
 *  filter as the sheet mounts) — reopen once more, and keep what is on screen
 *  out of the memory. "go": none on its way, or it has arrived. */
export function reopenStep(r: Reopening | null, here: string): "wait" | "again" | "go" {
  if (!r || here === r.to) return "go";
  return here === r.from ? "wait" : "again";
}
