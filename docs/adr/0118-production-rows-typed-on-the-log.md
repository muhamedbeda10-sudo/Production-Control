# Production rows can be typed on the Log

Beda, 16-12 (#941): rows are added on the Log as in Excel: an empty row at the table's foot (Enter adds the next), a row duplicated (Ctrl + D or the menu) or rows pasted from Excel. This narrows ADR 0082 ("papers come in through the API only") for production rows of one day: they go through the same intake as the API's `propose_record_papers` (`recordPaperRows`, `lib/server/paperIntake.ts`): the same paper checks, the same duplicate flags (each ticked on its own), the engine's review of the MOs that move, the tracking lock and the stale check, every write audited. A row with a BoM / FG and no MO is placed by the engine's own queue rule (no second rule). The rows join the paper open beside the table (`PaperRows.into`), else a recording of their own, source "typed on the Log". Right `papers.record`.

The typing rows, their review and the Fix popup load lazily, so /log is back under the 250 kB budget (249.1 kB) and ADR 0117's exception is no longer used.

## Considered Options

- Keep adding rows to the API only: rejected, Beda records corrections on the screen while the paper is open.
- A separate "Add rows" form: rejected, a new kind of popup; the rows are typed in the table itself with the Fix form's picks (`fixOptions`).
