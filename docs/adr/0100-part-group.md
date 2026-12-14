# Part group: a pooled parts-map line split without moving its papers

Beda 14-12 (#772): a TR parts map line must be one drawing part, by its drawing's name and count (no "Pressing beam upper (HV / LV) ×2", no "Stiffeners ×4" for two kinds), with one fixed numbering for every TR BoM; and the papers already recorded on a pooled Parts # must not break. So a pooled line is not edited or voided: it becomes a **Part group** (Parts Map column 12 `group`, its single parts' Parts #s, "14, 15"), and its parts are new lines of the same map and component. The engine reads a group's number as its parts: a paper's pieces on it count on each part by its pieces per unit over theirs together (`countedParts` in `lib/tracking/engine/stages.ts`, `LogExtra.counts`), in the buckets, the no-MO share (ADR 0050) and the day's pieces; the group itself is no part of the unit (the buckets' maps hold the single parts only), so the whole units of the old papers stay what they were (floor(q / Σ pcs)), an uneven paper's pieces are kept as shares (none lost) and new papers on the single parts add to them. A paper's pieces (qty × Parts # named) stay as recorded.

## Considered Options
- Re-number the old papers onto the new parts (a Log fix per row): rewrites hundreds of recorded rows and their history; a paper of one pooled number cannot say how its pieces split.
- Keep the first part on the old number: a number that changes meaning between BoMs and dates, against the fixed numbering Beda chose.

## Consequences
- A group's parts are live lines of its own map and component, none a group; a part held by a live group keeps its number and component and cannot be voided until the group lets it go (`groupIssues`, `holderOf` in `lib/tracking/partsMap.ts`, checked by the Parts maps' change, the `propose_parts_map_change` card's `set.group` and `check_bom_parts`). A group none of whose parts is on its map reads as a plain line.
- A group has no drawings of its own: the Machine plan matches its papers by its parts' names (`partNamesOf`), Trace's map counts its papers on its parts and lists no group as a part.
- The new TR paper lists single parts only; Hermes still accepts the old pooled numbers.

_Rule test: `lib/tracking/engine/rules.test.ts` "ADR 0100"._
