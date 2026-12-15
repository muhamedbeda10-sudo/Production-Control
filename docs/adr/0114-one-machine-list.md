# One machine list, in Factory settings; Plant setup leaves

Beda 15-12 (#850), after the review of what the app holds beyond recording and reports: the plant's machines were kept twice, Plant setup's `Machine` (17, with places and work centres; the machine stops are recorded on it) and Factory settings' `PaperMachine` (26 names; papers are checked against them), only four of them linked. We keep **one table, `Machine`, whose name is the machine as papers write it**: papers are checked against its active names (the engine's `TrackSettings.machines`, a vocabulary only: no figure depends on it), and stops are recorded on it. It is a Factory settings table (`LIB_TABLES` `machines`: name, asset code, department, work centre for a Cut machine, active), changed with the library's one editor and card (`propose_library_change`, key `planLibrary.edit`); a machine with stops is switched off, never deleted (a foreign key that restricts, and the editor says so). The shift hours and days off moved beside it (Factory settings › Shift hours, key `settings.shiftHours`). Supersedes the Plant setup part of ADR 0083.

## Consequences
- The migration keeps every name a paper may carry: a linked machine takes its paper name (Bodor 1 (B4-09), Bodor 2 (B4-10), B4-05, B4-06), Blanking takes B4-16 and its three stops (Beda: Blanking = B4-16), each other paper name becomes a machine (a B5 press = Bending, the fin machine = Fins, the rest Cutting).
- The twelve Plant machines no paper names leave (Beda's card "يتشالوا"); a stop on one would be kept as a stop typed by name. A stop on equipment not on the list is typed by name with its department, on Shifts and on the API's `propose_machine_stop` (`dept`).
- Gone: `Site`, `WorkCenter`, `PaperMachine`, `Machine.workCenterId / productLines / note`, the Plant setup screen (`/admin/plant` opens Factory settings › Machines), the `plant` screen id, the `plant.manage` key and its doc page.
- Merging machines that look like twins (GF and the GF 6k lasers, the Yawy punches and Punch 1-4) is a row change through the API once Beda says which equals which.

## Considered Options
- Keep the 12 Plant machines in the list beside the paper names: rejected by Beda, papers never name them and two names for one machine is the duplication this removes.
- Keep `PaperMachine` linked to `Machine`: rejected, the same machine kept twice.
