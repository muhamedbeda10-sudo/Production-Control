# Close-out log

**Close-out log** (`/closeout`) — the office's daily sheet of the ERP manufacturing orders to close, kept by hand.
Its columns are Date · SOI# · BOM · Product · MO# · Parent MO · QTY · By · Status, plus Notes.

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
The planner ticks ✓ Done once the MO is closed on the ERP, or ✗ Cancelled once a note says why; a second click on the lit mark opens the row again.
Marking a row Done stamps the moment, shown under the marks and exported as "Done at".
Rows that are the same closing read as one merged line carrying the total; the MO and the status typed there go to every row under it.
Notes are a list with time and author: a click on a note rewrites it, the line under it adds one, each can be deleted.

## When the Daily log changes

A closing lowered or deleted on the Daily log, the Plan Tracker or a Floor page takes its pieces off its Close-out rows, newest first.
A row marked Done keeps its pieces: the change is refused for them, or the row stays Done with a note when its closing is deleted.
A row lowered after the office worked it gets a note saying so.

## Filters, totals and export

The bar holds the period, a search across SOI, FG-CODE, MO, product and notes, the line and the status; the filters and the period stick between visits.
The cards above the table show each product's quantity in the period, closed and still open, and a card is the product filter.
The Excel export keeps the sheet's own headers.

## Closed dashboard

**Closed dashboard** (`/dashboards/closeout`, under Plan Tracker) reads only what was closed: the rows marked Done, both lines, each on the factory day it was marked Done (a row Done before that moment was kept counts on its logged day).
A switch beside the period counts each closing on its **Closed day** (the default) or on its **Logged day**, the day it was logged on the log (`?basis=logged`).
Its period comes from the date slicer (the last 30 days by default) and is compared with as many days just before it.
It shows a card per product (its quantity, its change against the days before and its daily average over the period, the empty days included), the quantity closed each day stacked by product, and each product's quantity beside the days before.
Each chart's numbers fold out as a table under it.
It is seen by whoever sees the Closed log (the same tab).

## Who can do what

Everyone who sees the tab reads it.
`closeout.edit` records on the transformer rows and `lv.closeout` on the LV panel rows.

## On the Plan Tracker

The tracker's Close-out column shows, per order and component, how much is marked Done on the log against the order's quantity, so what is closed and what is left reads at a glance.
