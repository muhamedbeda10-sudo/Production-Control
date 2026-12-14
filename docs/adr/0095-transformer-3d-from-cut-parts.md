# The transformers in 3D, drawn from their BoM's cut parts

Beda wants each transformer on Trace in 3D like the meter boxes (#742), so he sees what each parts map line is and where it sits. There is no drawing kept per model (65 TR BoMs, many revisions), so he chose (card 14-12) to draw each one from the **Planning library's cut-part sizes** its parts map lines link to, one 3D part per **parts map line** (the unit the papers count). The model is **built, not stored**: `lib/domain/trModel.ts` takes the BoM map's components and lines with their linked cut parts (now carrying L and W) and returns the same `BoxModel` the meter box uses; one placement table keyed by the TR map's standard line names puts each line where it sits, on the layout of the plant's USS tank drawing (fins back + fin-pocket side, cable box HV side, mono box LV side, core frame inside). The tank's length and width come from the tank base, its height from the walls. The 3D view, its colours and its join (`lib/tracking/box3d.ts`, now by the map node id for TR) are the meter box's; the model carries its own groups and words.

## Considered Options
- One fixed transformer for every model: no sizes, and a cable box on models with none.
- Waiting for SolidWorks / STEP files per model: exact, but nothing for months.
- One 3D part per cut part: more parts, but parts of one line always share its state.

## Consequences
- A line the table does not know is still drawn, small on its component, marked ≈ (approximate); a new standard line name joins the table.
- Shapes are simplified (no corrugation, bends or holes); sizes are as good as the library's.
- LV gets its 3D the same way once its parts carry sizes.
