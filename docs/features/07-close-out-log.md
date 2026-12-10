# Closing

**Closing** (`/closeout`; it was named the Closed log / Close-out log) — what still waits to be closed on the ERP (Odoo), kept by hand, both lines.
Its columns are Date · SOI# · BOM · Product · MO# · Parent MO · QTY · By · Status, plus Notes.

**Only what waits is on the page.** A row ticked Done leaves it and is listed on the **Daily log** under the department **Closed (Odoo)** (feature 2), on the factory day it was closed; the page reads the rows not Done (`NOT_DONE` in `lib/server/closeout.ts`) and opens on every day, since a row waits whatever day it was logged.
A cancelled row waits on nobody: it is listed only when the Status filter names a status (`visibleCloseoutEntries`), so it can still be found and opened again.

## Where the rows come from

A row is born from a closing on the floor (`lib/server/closeoutMirror.ts`):
- **Transformers:** a delivery recorded on Floor → Delivered, every component the core included. Painting and shot blast write no row.
- **LV:** a painting record (an LV panel, or a meter box part).

Until 24 Nov 2026 a transformer's painting (and the core's shot blast) wrote the row. Those rows stay, and a delivery logs only what of its order and component the log does not already hold, so a piece painted before then and delivered after is never logged twice.
It carries the day, SOI, product, quantity and the order it was closed on, with an empty MO#.
The FG-CODE is copied from the last row of the same SOI and product, or composed from the part code and the BOM and flagged as a guess until someone saves the row.
A meter box part's painting writes a row only for the boxes it completes.

## Closing by hand

The clerk types the ERP's MO number in place once the MO is printed from the ERP.
The planner ticks ✓ Done once the MO is closed on the ERP — the row then moves to the Daily log — or ✗ Cancelled once a note says why; a second click on the lit ✗ opens the row again.
Marking a row Done stamps the moment (`doneAt`), the day it is listed on in the Daily log and counted on by the Closed dashboard.
A row ticked Done by mistake is opened again from its line on the Daily log (the ↺ button, for whoever holds the line's Close-out key): it comes back here as "MO to be close".

## When the Daily log changes

A closing lowered or deleted on the Daily log, the Plan Tracker or a Floor page takes its pieces off its Close-out rows, newest first.
A row marked Done keeps its pieces: the change is refused for them, or the row stays Done with a note when its closing is deleted.
A row lowered after the office worked it gets a note saying so.

## Filters, totals and export

The bar holds the period, a search across SOI, FG-CODE, MO, product and notes, the line and the status; the filters and the period stick between visits.
The cards above the table show each product's quantity still to close in the period, and a card is the product filter.
The Excel export keeps the sheet's own headers.

## Closed dashboard

**Closed dashboard** (`/dashboards/closeout`, the Closing page's Closed view) reads only what was closed: the rows marked Done, both lines, each on the factory day it was marked Done (a row Done before that moment was kept counts on its logged day).
A switch beside the period counts each closing on its **Closed day** (the default) or on its **Logged day**, the day it was logged on the log (`?basis=logged`).
Its period comes from the date slicer (the last 30 days by default) and is compared with as many days just before it.
It shows a card per product (its quantity, its change against the days before and its daily average over the period, the empty days included), the quantity closed each day stacked by product, and each product's quantity beside the days before.
Each chart's numbers fold out as a table under it.
It is seen by whoever sees the Closing page (the same tab).

## Who can do what

Everyone who sees the tab reads it.
`closeout.edit` records on the transformer rows and `lv.closeout` on the LV panel rows; the same key opens a closed row again.

## On the Plan Tracker

The tracker's Close-out column shows, per order and component, how much is marked Done on the log against the order's quantity, so what is closed and what is left reads at a glance.
