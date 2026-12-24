# The pages are built anew beside today's, under `/new`

**Ended by ADR 0137 (24-12):** the new pages took today's addresses and the old ones are gone.

Beda 23-12 (#1279): the screens are built from the start on Hadi's own components, page by page; the engine, the data, the report and the rules stay. The new pages stand beside today's on the same data until Beda says to put them in their place.

## Decision

1. **Two documents.** `app/(now)/layout.tsx` is today's pages (Tailwind, `hadi-ui` 0.5.2's `adopt.css`, the app's own CSS); `app/new/layout.tsx` is the new ones (Hadi's whole stylesheet, its fonts and its components, no Tailwind). Each has its own `<html>`, so neither one's styles reach the other. Server actions, `api/`, `uploads/` and the error page of the root stay in `app/`.
2. **Two copies of the library while both stand:** `hadi-ui` (today's) and `hadi-next` (the same package, its newest version, under a second name).
3. **An address of `/new` is today's with a prefix**, and has today's rights, day, shift and line. One file knows which pages are made: `lib/domain/newPages.ts` (`NEW_PAGES`, `newHref`, `plainPath`). A link inside `/new` to a page not made yet opens today's.
4. **The new pages hold no figure and no rule**: they read the same feeds and call the same server actions.
5. **An exception to ADR 0105** (a change ships whole, no part shown before it is ready): `/new` ships unfinished, reached from Setup only, and changes nothing on today's pages. It ends when the new pages take today's addresses (a yes of its own from Beda); then `newPages.ts`, `app/(now)`, `hadi-ui` 0.5.2 and the prefix go.
6. **A first-load budget of 290 kB for a page under `/new`** (250 for today's): Hadi's shell, menus, dialogs and dates are about 80 kB that every new page shares and the browser keeps. A server component takes its parts from `components/new/kit.ts`, never from `hadi-next`, which would send the whole library.
7. **A table's layout (saved views, widths, hidden columns) is kept on the account**, through Hadi's `store`: `components/new/keptStore.ts` over the same `UserPref` rows and `saveUserPref`, under keys that start `new:`. No new table. A new table takes a `name` of its own, never an old one's.

## Consequences

- With two root layouts there is no one "Page not found": each document has its catch-all page, and `app/api/[...rest]` answers 404 for the API.
- Going from one document to the other loads the page whole.
- The light / dark choice is kept in a cookie beside the browser's storage, so the server draws a new page in it at once.
