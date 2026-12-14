# One drawn reference per group of alike transformer BoMs

Drawing every TR BoM's tank from its drawings is too much work now (Beda 14-12, #763), so one BoM of each group is drawn in full as the reference and the group's other BoMs borrow its shapes in the 3D (`lib/domain/shapeReference.ts`). A group = the BoM code's family (first two digits) + the assemblies it has beyond core frame, top cover and tank (CB, MB, AR …, from the Planning library's models); Beda left the split to us. A BoM's cut part with no 3D shapes of its own takes the reference's part of the same assembly and name: as drawn when both are of one standard drawing (a design code no BoM owns), else stretched about its frame by the two BoMs' tank base / front wall / upper pressing beam sizes; only when it has as many pieces. Borrowed parts are marked ≈ and the view names the reference. The first reference is 14002E13M13 complete (core frame, tank, fins, top cover), in new frames `tank` and `top`; the drawn parts no map line takes (fins, stiffeners, chamber frames, rods, lifting stiffeners) are drawn "Not on the map", and the whole Fins / Mono Frame components take the drawn parts their names are in.

## Considered Options
- Copy the reference's rows into each BoM's own rows: many copies to keep in step, and no way to tell a drawn part from a borrowed one.
- Group by the parts maps' components only: the library already says which assemblies a model has, before any map.

## Consequences
- Nothing is stored per BoM: a reference's correction reaches its whole group at once; a BoM's own rows always win.
- Names that differ between BoMs (another designer's naming) borrow nothing: those parts stay sized blocks until the BoM or its name is fixed.
