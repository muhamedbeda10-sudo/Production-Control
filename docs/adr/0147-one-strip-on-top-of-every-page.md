# One strip on top of every page and view

Beda 27-12: what stands on top is out of order everywhere and its order changes from page to page; he does not like the filters. Measured on 33 views: the tabs began at five places across and seven down, Excel stood in four places, the line was a switch on one view and a list on another, and one page had three rows of buttons that all looked like tabs.

## Decision

1. **One component**, `Strip` (`components/pages/strip/Strip.tsx`), draws the top of every page and view; no page builds a `PageBar` of its own.
2. **The first line:** the day (`DayPick`), the page's views, its own buttons with the main one last, Print, Excel; the app's search stands in the corner. Nothing here moves between two views of a page. One order's own page has the views of Orders.
3. **The second line holds only what narrows the page**, always in this order: the line, the shift, the BoM, the page's own filters, Clear, the search at the end. The BoM comes before the order, as Beda reads.
4. **The shift is a filter** and shows only where the page counts by it. It keeps its word in the address.
5. **One set of views a page.** Orders' seven views and Today's six stand in one row each; a list inside a view (the handover's steps, which report) stands first on the second line.
6. **One look for a filter:** a button that says what it narrows by, coloured while it narrows, a list with a search, several choices where they make sense, a cross that takes it off; a choice of two to four stands open in the same frame. One press clears them all, the shift too.
7. **Counts that pick rows and the grouping stand in the table's own toolbar**, over the rows they are about.
8. A line never breaks: the filters grow narrow together, then move under the finger. On a phone and beside a panel Print and Excel are their signs and the search has its own line.

The addresses keep their words, so kept links and macros open as before. A filter that took one choice reads the older word and may hold several; one that no row has now still narrows and is still named (`choicesOf`, `lib/domain/choices.ts`). One word changed: the data checks take one line, as every page does, and an address with two lines opens on all of them.

## Not taken

- Filters behind one button, or in a panel: what narrows the page must be in sight (Beda 15-12).
- The day as a filter on the second line: it changes what the page is about, not which rows show.
