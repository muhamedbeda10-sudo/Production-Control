# A cut part's real shape kept in the Planning library

Beda wants each TR part we make drawn exactly as its design drawing shows it (14-12, #758), counts the same. There is no STEP of the assemblies in E:\Design, so he chose to draw from the PDF + DXF, store each BoM's drawing as a **table in the Planning library** (3D shapes, `LibShape3d`) and change it in the app on cards with no deploy. A row is one flat plate of one piece of a cut part: its outline and holes in a plane of an assembly's own frame, pushed out by its thickness (`lib/domain/drawnShape.ts`). The TR 3D view still builds the model from the parts map (ADR 0095); a line whose cut parts have rows draws those plates (the frame placed in the tank, lifted with its assembly), every other line as before. Only the parts we make get rows; core, coils, wood and bolts stay simple context. Pilot: 14002E13M13's core frame, seeded by the table's migration.

## Considered Options
- STEP files per assembly from SolidWorks: exact, but not in the design folder.
- The shapes as code per BoM (like the meter box's `boxModel.ts`): every fix a deploy.

## Consequences
- The table is a planner table with no planner file (`group`), read one BoM at a time; a text cell has a form (`pattern`).
- `BoxShape` has a third kind, `plate`; every reader of a shape's size goes through `shapeBounds`.
- A new frame (tank, top cover, cable box) is a code change: its anchor in the tank (`frameOf`).
