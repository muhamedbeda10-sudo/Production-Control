# The new pages take today's addresses, and the old ones go

Beda 24-12 ("تمام نفذ كله وشيل الصفحات القديمه عادى"): the pages built on Hadi under `/new` (ADR 0134) replace the old ones. It ends the exception of ADR 0134 (point 5) and supersedes ADR 0131 (the look laid on the app's own kit) and the table views and colour limits of ADR 0115.

## Decision

1. **One set of pages:** `app/(app)/` (behind the sign-in) and `app/(door)/` (the way in), their parts in `components/pages/`. The old pages, their kit, their stylesheet and Tailwind are deleted. **Code only:** no table, recorded row, photo or report definition is touched.
2. **One library:** `hadi-ui`, whole and as it comes (its components, stylesheet and fonts). The app's own CSS holds only what stands on its pages (`app/(app)/pages.css`) and its charts (`components/charts/charts.css`).
3. **Kept addresses open:** `/new/...` goes to the same address without it (`next.config.ts`); the older words of `/orders` (`q`, `late`, `nomap`, a grouping with no view) are read by `ordersAddress` in `lib/domain/links.ts`.
4. **A table's look has one store:** the account's `new:` settings that Hadi reads and writes. The API reads and sets them with `get_table_looks` / `propose_table_look`; the older tools for saved views, colour limits and layouts are gone (nothing was stored through them). The `ViewSetting` table stays, unread.
5. **First-load budget: 290 kB for every page.**
6. **What reads slow facts never holds a page:** one order opens at once and its expected finish follows (`orderPage`'s `later`), since a write leaves the last 40 days' facts to be built again.

## Consequences

- What the old pages did and the new ones do not is listed in `docs/product.md`, "Left out at the swap", so it is a choice and not a loss nobody saw.
- Going back is the release before, not a switch: both stood side by side in releases 81 to 83.
