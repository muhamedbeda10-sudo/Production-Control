# The look comes from the hadi-ui library

**Superseded by ADR 0137 (24-12):** the pages are built from the library's own components; the app's kit is gone.

Supersedes point 5 of ADR 0130 (a white page, thin rules, no cards, no shadows). Beda 22-12: his applications share one design system, Hadi (`hadi-ui`), and this app takes its modern look on every page at once.

## Decision

1. **One package.** `hadi-ui` is installed from `vendor/hadi-ui-<version>.tgz`, kept in the repo, so a build needs no registry of ours. `app/globals.css` imports `hadi-ui/adopt.css`: the library's tokens and components, made for an application that has screens of its own (it styles no plain element). `<html>` carries `hd-root` (since 0.5.0 the library has one look, so no look's name).
2. **The app's token names stay** and point at the library's. Every screen, chart and table reads them already, so one place changes them all.
3. **The library draws, the app behaves.** Buttons, badges, switches, tabs and the tooltip wear the library's classes; tables, menus, dialogs, panels, filters and the five pages are drawn from its tokens. The app's kit keeps its keys, focus, Escape order, sorting, column widths, exports and printing: the library's React components are not mounted, so the JavaScript a page loads does not grow.
4. **Paper is always light**: the dark values stand inside `@media screen`.

## Considered Options

- **Mount the library's React components in place of the kit's.** Rejected: the kit's dialogs, menus and tables hold behaviour the library has no place for (one Escape order over stacked popups, the Excel-like rows, the merged heads), and each page would load a second set of overlays.
- **Copy the look into `globals.css`.** Rejected: the next change of the library would not reach this app.

## Consequences

- No figure, rule, right, address or stored value changed.
- A new look of the library reaches the app by changing the TGZ (docs/design-system.md 1).
