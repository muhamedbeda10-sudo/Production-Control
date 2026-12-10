# Design system

Build from these parts only; a new pattern is a PR to this file first. Kit = `components/primitives.tsx`, `components/ui.tsx`, `components/DataTable.tsx`, `components/FilterControls.tsx`, `components/Modal.tsx`, `components/dialogs.tsx`, `components/Popover.tsx`; tokens in `app/globals.css`.

1. **Tokens:** semantic colours only (no hex, no Tailwind palette such as `text-red-600`); type sizes from the scale (no `text-[13px]`); theme radii and shadows. Every colour token has a dark value.
2. **Lines:** `LineSwitch` wherever a line is chosen; it lists `PRODUCT_LINES` (TR, LV, MB). Target name `LinePicker` with `--line-*` colours (#283).
3. **Filters:** `FilterSelect` is the only dropdown filter (`required` when never empty; `useAddressFilter` when the server answers); `SearchBox`; layout from `FilterBar` (line, view, search, filters, more, count, reset, export).
4. **Day or period:** `DateSlicer` / `UrlDateSlicer`; no native date input in a bar.
5. **Switches:** one segmented control (icon + word, `aria-pressed` or `aria-current`); `ViewTabs` for views.
6. **Popups:** `Modal` for dialogs (dirty forms ask before closing); `useConfirm` (`components/dialogs.tsx`) for every destructive action, never `confirm()`; `useAsk` for a short answer; `Popover` for menus and pop-outs; no hand-made `role="dialog"`.
7. **Tables:** `TableFrame` + `Th` + `useSheet` (pinned head, column chooser, export, empty row via `SheetEmpty` / `TableEmpty`, `useRowLimit` over 200 rows); centred by the global rule.
8. **Buttons:** `Button` (primary, secondary, ghost, danger; `busy`) and `IconButton` with a label (`components/primitives.tsx`).
9. **Forms:** `Field` + `Input` / `Select` (`.ctl`, 42 px on touch, `type` always set); errors via a note + `aria-invalid`; `inputMode` on numbers; `spellCheck={false}` on codes.
10. **Figures and states:** `Num`, `Badge`, `ProgressRing`; `TableSkeleton`, `ErrorState`, `TableEmpty`.
11. **Charts:** `ResponsiveContainer` only from `components/charts/zoom.tsx`.

## Checks

- ESLint (`eslint.config.mjs`): `no-restricted-syntax` UI rules (warnings until a family reaches 0, then errors).
- `tests/guards/designLint.test.ts`: ratchet of native `<select>`, unframed `<table>`, `confirm()`, hex colours, palette classes, `text-[Npx]`, `role="dialog"`, native date inputs.
- Before a UI change ships: eye check light + dark, phone + desktop; `a11y-enforcer`.
