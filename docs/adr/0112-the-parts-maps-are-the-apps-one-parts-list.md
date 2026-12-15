# The parts maps are the app's one parts list; the models and cut parts leave the app

Supersedes ADR 0075. Changes ADR 0043 (the Planning library keeps the gaps and the factory settings, no longer the models and cut parts) and #391 (a TR map line linked to the library's cut parts).

Beda 15-12 (#848): "انا محتاج البارتس ماب بس دلوقتى"; card: remove Cut parts and Models, keep an Excel copy. The cutting planner, which the cut parts were kept for, is a separate application with its own copy (ADR 0110), so the app kept a second parts list beside the parts maps that only fed a seed and a link check.

## Decision

1. **`LibModel` and `LibCutPart` are dropped** (approved-destructive, backup first; an Excel copy of both and of the gaps is in the project files), with the library gap rows that were about them: only the "Temporary parts map" rows of `LibGap` stay (Gaps › Temporary maps).
2. **A BoM's map is made line by line** (Parts maps, or the API's `propose_parts_map_change` add; a whole approved map can still be pasted): no seed from the library, no `propose_parts_map_seed`, no `propose_library_parts`.
3. **A TR line's drawings are typed names** (`libNames`, shown as "Drawings"): one name on one line of a map is still checked; nothing checks them against a library.
4. **The BoM parts check** (`check_bom_parts`, Gaps › Parts maps) keeps two findings: a BoM with no map and a map line the parts maps refuse.

## Considered Options

- Keep the cut parts dormant for the drawings' names: rejected, two parts lists drift (461 of 4,411 rows had no design code) and nothing in the app needs their sizes.
- ADR 0075's one card for a BoM's whole cut-parts list: gone with the table.
