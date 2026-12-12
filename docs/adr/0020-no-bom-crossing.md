# A record never crosses to another BoM

Formerly D133 (with D149).

A Log record that names a BoM is placed only on MOs of that BoM, oldest open first; what they do not need stays "not placed" and is never moved to an MO of another BoM. A record with an FG and no BoM goes to the FG's MOs oldest first. Oldest = the order's queue: for TR its first weekly sheet, then its plan row (ADR 0049). Production on a closed order stays in the Log, flagged, on no MO.

## Consequences

- The engine still lists the unplaced rows (the Log's check column), but no "FOR REVIEW" table is shown on the report tabs (D149: do not bring them back).
