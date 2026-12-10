# Design system

Build from these parts only; a new pattern is a PR to this file first. Kit = `components/primitives.tsx`, `components/ui.tsx`, `components/DataTable.tsx`, `components/FilterControls.tsx`, `components/Modal.tsx`, `components/dialogs.tsx`, `components/Popover.tsx`, `components/LinePicker.tsx`; tokens in `app/globals.css`.

1. **Tokens:** semantic colours only (no hex outside a token, except an asset such as the sign-in picture or the web manifest; no Tailwind palette such as `text-red-600`); type sizes from the scale: `text-label` (11), `text-fine` (12), `text-body` (13), `text-md` (14), `text-read` (15, text to read: the assistant's answers, the sign-in form), `text-title`, `text-kpi`, never `text-[13px]`; radii `rounded-ctl` / `rounded-card` / `rounded-panel`; `shadow-sm` / `-md` / `-lg`. Every colour token has a dark value.
2. **Lines:** `LinePicker` wherever a line is chosen: `mode="route"` when the line is the address (`?line=`), `mode="filter"` when it narrows a list (`lines={SHOP_LINES}` where attendance is per shop). It lists `PRODUCT_LINES` (TR, LV, MB). A line's colour is `--line-tr|lv|mb` (fill) and `--line-*-ink` (text), or the class `.line-tr|lv|mb`; never a chart colour picked by hand.
3. **Filters:** `FilterSelect` is the only dropdown filter (`required` when never empty; `useAddressFilter` when the server answers); `SearchBox`; layout from `FilterBar` (line, view, search, filters, more, count, reset, export). A list's filters live in the address: `useSavedFilter("<group>.<key>")` reads and writes the param registered in `FILTER_PARAMS` (`lib/domain/filterAddress.ts`), so a link opens the list filtered and drawn once; a pick is a history step (the search box replaces), so Back undoes it. The screen's `RememberLastVisit` reopens the tab on its last filters (per line; a view with filters of its own keeps its own memory).
4. **Day or period:** `DateSlicer` / `UrlDateSlicer` in a bar; a day typed in a form is `DateInput` (`components/primitives.tsx`). No native date input outside the kit.
5. **Switches:** one segmented control (icon + word, `aria-pressed` or `aria-current`); `ViewTabs` for views.
6. **Popups:** `Modal` for dialogs (dirty forms ask before closing); `useConfirm` for every destructive action, never `confirm()`; `useAsk` for a short answer (both `components/dialogs.tsx`); `ContextMenu` for menus; `Popover` / `usePopover` / `useDismiss` for a panel off a button (outside press or Escape closes, Escape returns focus); no hand-made `role="dialog"` or dismiss listeners.
7. **Tables:** one `TableFrame` per table (`card` for its own surface, border and corner; `density="own"` only for an editable grid or the trackers; the guard counts tables against frames) + `Th` + `useSheet` (pinned head, column chooser, export, empty row via `SheetEmpty` / `TableEmpty`, `useRowLimit` over 200 rows); centred by the global rule.
8. **Buttons:** `Button` (variant primary, secondary, ghost, danger = a row's quiet red, danger-solid = the filled red that commits; size; `busy`) and `IconButton` (`label` required); the `.btn` classes under them.
9. **Forms:** `Field` (`layout` inline / stack / block; its small-caps label is `FieldLabel`, also a fieldset's `legend`) + `Input` / `Select` (form size, or `compact` = `.ctl`; 42 px on touch, `type` always set, ESLint checks); errors via a note + `aria-invalid`; `inputMode` on numbers; `spellCheck={false}` on codes; `autoComplete="new-password"` where a password is set.
10. **Figures and states:** `Num`, `Badge`, `ProgressRing`; `TableSkeleton`, `ErrorState`, `TableEmpty`.
11. **Charts:** `ResponsiveContainer` only from `components/charts/zoom.tsx`.

## Checks

- ESLint (`eslint.config.mjs`): `no-restricted-syntax` UI rules (warnings until a family reaches 0, then errors).
- `tests/guards/designLint.test.ts`: ratchet of native `<select>`, unframed `<table>`, `confirm()`, hex colours, palette classes, `text-[Npx]`, `role="dialog"`, native date inputs.
- Before a UI change ships: eye check light + dark, phone + desktop; `a11y-enforcer`.
